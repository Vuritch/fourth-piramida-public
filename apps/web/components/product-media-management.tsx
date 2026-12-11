"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import type { CatalogEditorElement } from "@/lib/catalog-editor-form";
import { Can } from "@/components/access-provider";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch, fetchApiPageResponse as fetchPage } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { T, useT } from "@/components/localization-provider";
import { useConfirm } from "@/components/confirmation-provider";
import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ModernImage } from "@/components/ui/modern-image";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Image as ImageIcon,
  Link as LinkIcon,
  LoaderCircle,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Product = Readonly<{ id: string; name: string; code: string; status: string }>;
type Media = Readonly<{
  id: string;
  productId: string;
  role: "COVER" | "GALLERY";
  sourceUrl: string;
  mimeType: string;
  altText: string;
  width: number | null;
  height: number | null;
  sortOrder: number;
}>;

type MediaDraft = {
  sourceUrl: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/avif";
  altText: string;
  width: string;
  height: string;
  sortOrder: string;
};

const emptyDraft: MediaDraft = {
  sourceUrl: "",
  mimeType: "image/jpeg",
  altText: "",
  width: "",
  height: "",
  sortOrder: "0",
};

const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-xs sm:text-sm shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-[#d4af37]/30";

function toDraft(media: Media | undefined): MediaDraft {
  if (!media) return { ...emptyDraft };
  return {
    sourceUrl: media.sourceUrl,
    mimeType: media.mimeType as MediaDraft["mimeType"],
    altText: media.altText,
    width: media.width?.toString() ?? "",
    height: media.height?.toString() ?? "",
    sortOrder: media.sortOrder.toString(),
  };
}

function toPayload(draft: MediaDraft) {
  return {
    sourceUrl: draft.sourceUrl.trim(),
    mimeType: draft.mimeType,
    altText: draft.altText.trim(),
    width: draft.width === "" ? null : Number(draft.width),
    height: draft.height === "" ? null : Number(draft.height),
    sortOrder: Number(draft.sortOrder),
  };
}

const readData = readApiData;

function normalizeFileType(file: File): MediaDraft["mimeType"] | null {
  const type = file.type.toLowerCase().trim();
  if (type === "image/jpeg" || type === "image/jpg" || type === "image/pjpeg" || type === "image/jfif") {
    return "image/jpeg";
  }
  if (type === "image/png" || type === "image/x-png") {
    return "image/png";
  }
  if (type === "image/webp") {
    return "image/webp";
  }
  if (type === "image/avif") {
    return "image/avif";
  }

  // Fallback to file extension (crucial on Windows when registry MIME associations are missing)
  const name = file.name.toLowerCase();
  if (/\.(jpe?g|jfif)$/i.test(name)) return "image/jpeg";
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.webp$/i.test(name)) return "image/webp";
  if (/\.avif$/i.test(name)) return "image/avif";

  return null;
}

function MediaFields({
  draft,
  onChange,
  gallery = false,
  disabled,
  onUploadingChange,
}: Readonly<{
  draft: MediaDraft;
  onChange: React.Dispatch<React.SetStateAction<MediaDraft>>;
  gallery?: boolean;
  disabled: boolean;
  onUploadingChange?: (value: boolean) => void;
}>) {
  const translateUi = useT();
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sourceMode, setSourceMode] = useState<"upload" | "url">("upload");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  useEffect(() => { onUploadingChange?.(uploading); }, [uploading, onUploadingChange]);

  function update(key: keyof MediaDraft, value: string) {
    onChange((prev) => ({ ...prev, [key]: value }));
  }

  async function processAndUploadFile(file: File) {
    if (!file || disabled || uploading) return;
    setUploadError(null);
    setUploadSuccess(null);

    const detectedMime = normalizeFileType(file);
    if (!detectedMime) {
      setUploadError(translateUi("Please select a JPEG, PNG, WebP, or AVIF image."));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError(translateUi("Image file size must be 10 MB or less."));
      return;
    }

    const suggestedAlt = file.name
      .replace(/\.[^/.]+$/, "")
      .replace(/[-_]+/g, " ")
      .trim();

    // Set the suggestion before asynchronous work, so a late upload response can
    // never insert filename text while the operator is editing the caption.
    onChange(prev => ({ ...prev, altText: prev.altText.trim() ? prev.altText : suggestedAlt }));
    setUploadProgress(0);
    setUploading(true);

    try {
      const res = await fetch("/api/platform/catalog/media/upload", {
        method: "POST",
        headers: { "content-type": detectedMime },
        body: file,
        onUploadProgress: setUploadProgress,
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? translateUi("Failed to upload image."));
      }

      const resJson = (await res.json()) as { data: { url: string; fileName: string; mimeType: "image/webp"; width: number; height: number } };

      // Dispatch single atomic state update to prevent stale closure overwrites
      onChange((prev) => ({
        ...prev,
        sourceUrl: resJson.data.url,
        mimeType: (resJson.data.mimeType as MediaDraft["mimeType"]) || detectedMime,
        width: resJson.data.width ? String(resJson.data.width) : "",
        height: resJson.data.height ? String(resJson.data.height) : "",
      }));

      setUploadSuccess(translateUi("Photo uploaded: {name}", { name: file.name }));
    } catch (err) {
      setUploadError(requestErrorMessage(err, translateUi("Upload failed.")));
    } finally {
      setUploading(false);
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void processAndUploadFile(file);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void processAndUploadFile(file);
  }

  return (
    <div className="space-y-4">
      {/* Source Selection Mode Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-3">
        <span className="text-xs font-semibold text-foreground">
          <T source="Image source" />
        </span>
        <div className="inline-flex rounded-xl bg-muted/70 p-1 text-xs border border-border/60">
          <button
            type="button"
            onClick={() => setSourceMode("upload")}
            disabled={disabled || uploading}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition font-medium cursor-pointer text-xs",
              sourceMode === "upload"
                ? "bg-background text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Upload className="size-3.5" />
            <span><T source="Upload from device" /></span>
          </button>
          <button
            type="button"
            onClick={() => setSourceMode("url")}
            disabled={disabled || uploading}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition font-medium cursor-pointer text-xs",
              sourceMode === "url"
                ? "bg-background text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <LinkIcon className="size-3.5" />
            <span><T source="Image link / URL" /></span>
          </button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground"><T source="Tour photo links are public. Use promotional photos without private information." /></p>
      {sourceMode === "upload" ? (
        <div className="space-y-3">
          <input
            id={inputId}
            type="file"
            ref={fileInputRef}
            accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif,.jfif"
            onChange={handleFileChange}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            disabled={disabled || uploading}
          />

          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !disabled && !uploading) {
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!disabled && !uploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "group relative flex flex-col items-center justify-center p-6 sm:p-7 rounded-2xl border-2 border-dashed transition-all duration-200 text-center select-none",
              disabled ? "opacity-50 cursor-not-allowed border-border" : "",
              isDragging
                ? "border-[#d4af37] bg-[#d4af37]/10 dark:bg-[#d4af37]/15 ring-2 ring-[#d4af37]/25"
                : "border-[#e5e0d2] bg-[#faf9f5]/60 hover:border-[#d4af37] hover:bg-[#faf9f5] dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-[#d4af37]/60 dark:hover:bg-white/[0.04]",
            )}
          >
            {uploading ? (
              <div className="flex flex-col items-center gap-2.5 py-4">
                <LoaderCircle className="size-8 animate-spin text-[#d4af37]" />
                <p className="text-xs sm:text-sm font-semibold text-foreground">
                  <T source="Uploading photo from your device…" />
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {uploadProgress < 100
                    ? <progress className="h-2 w-36" max={100} value={uploadProgress} aria-label={translateUi("Uploading")} />
                    : <T source="Optimizing image and generating fast WebP asset..." />}
                </p>
              </div>
            ) : draft.sourceUrl && draft.sourceUrl.startsWith("/uploads/") ? (
              <div className="flex flex-col items-center gap-3">
                <ModernImage
                  optimizePublic
                  sizes="240px"
                  src={draft.sourceUrl}
                  alt={draft.altText || translateUi("Uploaded preview")}
                  className="h-36 w-auto max-w-full object-contain"
                  containerClassName="relative rounded-xl overflow-hidden border border-border shadow-xs max-h-40 bg-muted flex items-center justify-center min-w-44 min-h-36"
                  loadingLabel={translateUi("Loading preview…")}
                >
                  {draft.width && draft.height && (
                    <span className="absolute bottom-1.5 end-1.5 rounded-md bg-black/70 backdrop-blur-xs px-1.5 py-0.5 text-[10px] font-mono text-white z-20">
                      {draft.width} × {draft.height}
                    </span>
                  )}
                </ModernImage>
                <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>{uploadSuccess ? translateUi(uploadSuccess) : <T source="Photo uploaded from device" />}</span>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled || uploading}
                  className={cn(
                    "inline-flex items-center justify-center text-xs font-semibold h-8 px-4 rounded-full border border-[#e5e0d2] bg-background hover:border-[#d4af37] hover:bg-muted/30 dark:border-white/15 transition cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]",
                    disabled && "opacity-50 pointer-events-none",
                  )}
                >
                  <T source="Choose a different photo" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={disabled || uploading}
                className={cn(
                  "flex flex-col items-center justify-center w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] rounded-xl",
                  disabled && "pointer-events-none",
                )}
              >
                <div className="flex size-12 items-center justify-center rounded-2xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] mb-2.5 group-hover:scale-105 transition-transform">
                  <Upload className="size-5.5" />
                </div>
                <p className="text-xs sm:text-sm font-bold text-[#0b1329] dark:text-white">
                  <T source="Click to upload or drag & drop photo here" />
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2">
                  <span className="rounded-full bg-muted/80 px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground uppercase">
                    <T source="JPEG, PNG, WebP, AVIF" />
                  </span>
                  <span className="text-muted-foreground/60 text-xs">·</span>
                  <span className="rounded-full bg-muted/80 px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    <T source="Max 10 MB" />
                  </span>
                </div>
              </button>
            )}
          </div>

          {uploadError && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertCircle className="size-4 shrink-0" />
              <span>{translateUi(uploadError)}</span>
            </div>
          )}
        </div>
      ) : (
        <label className="space-y-1.5 text-xs sm:text-sm font-semibold block">
          <span className="text-[#0b1329] dark:text-white"><T source="Public HTTPS image URL *" /></span>
          <Input
            type="url"
            value={draft.sourceUrl}
            onChange={(event) => update("sourceUrl", event.target.value)}
            placeholder={translateUi("https://images.example.com/tour-photo.jpg")}
            required
            maxLength={2048}
            disabled={disabled}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
          />
        </label>
      )}

      {/* Primary fields: Caption & Display Order */}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={cn("space-y-1.5 text-xs sm:text-sm font-semibold", gallery ? "sm:col-span-2" : "sm:col-span-3")}>
          <div className="flex items-center justify-between">
            <span className="text-[#0b1329] dark:text-white"><T source="Photo caption / Alt text *" /></span>
            <span className="text-[10px] text-muted-foreground font-normal">
              <T source="Required for SEO & screen readers" />
            </span>
          </div>
          <Input
            value={draft.altText}
            onChange={(event) => update("altText", event.target.value)}
            placeholder={translateUi("e.g. Panoramic view of Karnak Temple at sunset")}
            required
            minLength={2}
            maxLength={250}
            disabled={disabled}
            className="rounded-xl h-10 text-xs sm:text-sm"
          />
        </label>

        {gallery ? (
          <label className="space-y-1.5 text-xs sm:text-sm font-semibold">
            <span className="text-[#0b1329] dark:text-white"><T source="Display order" /></span>
            <Input
              type="number"
              min={0}
              max={100000}
              value={draft.sortOrder}
              onChange={(event) => update("sortOrder", event.target.value)}
              disabled={disabled}
              className="rounded-xl h-10 text-xs sm:text-sm"
              placeholder={translateUi("e.g. 1")}
            />
          </label>
        ) : null}
      </div>

      {/* Advanced Technical Metadata (Collapsed by default so operators are not confused) */}
      <details className="group/adv rounded-xl border border-[#e5e0d2] dark:border-white/10 bg-muted/20 p-3 text-xs">
        <summary className="flex items-center justify-between cursor-pointer font-semibold text-muted-foreground hover:text-foreground select-none">
          <span><T source="Advanced image metadata (format & dimensions)" /></span>
          <ChevronDown className="size-3.5 transition-transform duration-200 group-open/adv:rotate-180" />
        </summary>
        <div className="grid gap-3 sm:grid-cols-3 pt-3 mt-2 border-t border-[#e5e0d2]/60 dark:border-white/10">
          <label className="space-y-1 text-xs font-medium">
            <span className="text-muted-foreground"><T source="Image format" /></span>
            <Select
              className={selectClass}
              value={draft.mimeType}
              onChange={(event) => update("mimeType", event.target.value)}
              disabled={disabled}
            >
              <option value="image/jpeg"><T source="JPEG" /></option>
              <option value="image/png"><T source="PNG" /></option>
              <option value="image/webp"><T source="WebP" /></option>
              <option value="image/avif"><T source="AVIF" /></option>
            </Select>
          </label>

          <label className="space-y-1 text-xs font-medium">
            <span className="text-muted-foreground"><T source="Width (px)" /></span>
            <Input
              type="number"
              min={1}
              max={50000}
              value={draft.width}
              onChange={(event) => update("width", event.target.value)}
              placeholder={translateUi("Auto")}
              disabled={disabled}
              className="rounded-xl h-10 text-xs font-mono"
            />
          </label>

          <label className="space-y-1 text-xs font-medium">
            <span className="text-muted-foreground"><T source="Height (px)" /></span>
            <Input
              type="number"
              min={1}
              max={50000}
              value={draft.height}
              onChange={(event) => update("height", event.target.value)}
              placeholder={translateUi("Auto")}
              disabled={disabled}
              className="rounded-xl h-10 text-xs font-mono"
            />
          </label>
        </div>
      </details>
    </div>
  );
}

export function ProductMediaManagement({
  initialProductId,
  hideProductSelect = false,
  onSaved,
  onBusyChange,
  onDirtyChange,
}: Readonly<{ initialProductId?: string; hideProductSelect?: boolean; onSaved?: () => void; onBusyChange?: (busy: boolean) => void; onDirtyChange?: (dirty: boolean) => void }> = {}) {
  const translateUi = useT();
  const confirm = useConfirm();
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [media, setMedia] = useState<readonly Media[]>([]);
  const [loadedProductId, setLoadedProductId] = useState("");
  const [coverDraft, setCoverDraft] = useState<MediaDraft>({ ...emptyDraft });
  const [galleryDraft, setGalleryDraft] = useState<MediaDraft>({ ...emptyDraft });
  const [isReplacingCover, setIsReplacingCover] = useState(false);
  const [showAddGallery, setShowAddGallery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false), [galleryUploading, setGalleryUploading] = useState(false);
  useEffect(() => { onBusyChange?.(busy || coverUploading || galleryUploading); }, [busy, coverUploading, galleryUploading, onBusyChange]);

  useEffect(() => {
    if (initialProductId) {
      setProductId(initialProductId);
    }
  }, [initialProductId]);

  useEffect(() => {
    let active = true;
    (hideProductSelect && initialProductId
      ? fetchPage(`/api/platform/catalog/products/${encodeURIComponent(initialProductId)}`, { cache: "no-store" })
          .then(readData<Product>)
          .then((product) => [product])
      : fetchPage("/api/platform/catalog/products/lookup", { cache: "no-store" }).then(readData<readonly Product[]>))
      .then((rows) => {
        if (!active) return;
        setProducts(rows);
        setProductId((current) => initialProductId || current || rows[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, translateUi("Unable to load products.")));
      });
    return () => {
      active = false;
    };
  }, [initialProductId, hideProductSelect, translateUi]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    setLoadedProductId("");
    setMedia([]);
    setCoverDraft({ ...emptyDraft });
    fetchPage(`/api/platform/catalog/products/${encodeURIComponent(productId)}/media`, { cache: "no-store" })
      .then(readData<readonly Media[]>)
      .then((rows) => {
        if (!active) return;
        setMedia(rows);
        const currentCover = rows.find((item) => item.role === "COVER");
        setCoverDraft(toDraft(currentCover));
        setLoadedProductId(productId);
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, translateUi("Unable to load media.")));
      });
    return () => {
      active = false;
    };
  }, [productId, translateUi]);

  const product = products.find((item) => item.id === productId);
  const editable = loadedProductId === productId;
  const isMediaLoading = Boolean(productId && loadedProductId !== productId && !error);
  const cover = media.find((item) => item.role === "COVER");
  const gallery = media.filter((item) => item.role === "GALLERY");
  const isCoverConfigured = Boolean(cover);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => { onDirtyChangeRef.current?.(isReplacingCover || showAddGallery); }, [isReplacingCover, showAddGallery, cover?.id]);

  async function saveCover(event?: FormEvent<HTMLFormElement>): Promise<boolean> {
    if (event) event.preventDefault();
    if (!productId || !editable || coverUploading) return false;
    if (!coverDraft.sourceUrl.trim()) {
      if (isReplacingCover) {
        const msg = translateUi("Please select a photo or enter an image URL.");
        toast.error(msg);
        return false;
      }
      return true;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/media/cover`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(toPayload(coverDraft)),
      });
      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message || translateUi("Unable to save cover image."));
      }
      const saved = await readData<Media>(response);
      setMedia((current) => [...current.filter((item) => item.role !== "COVER"), saved]);
      setIsReplacingCover(false);
      await completeSavedCallback(() => onSaved?.());
      toast.success(translateUi("Cover image saved."));
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to save cover image."));
      toast.error(msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addGallery(event?: FormEvent<HTMLFormElement>): Promise<boolean> {
    event?.preventDefault();
    if (!productId || !editable || galleryUploading) return false;
    if (!galleryDraft.sourceUrl.trim()) {
      const msg = translateUi("Please select a photo or enter an image URL.");
      toast.error(msg);
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/media/gallery`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(toPayload(galleryDraft)),
      });
      const saved = await readData<Media>(response);
      setMedia((current) => [...current, saved]);
      setGalleryDraft({ ...emptyDraft });
      setShowAddGallery(false);
      await completeSavedCallback(() => onSaved?.());
      toast.success(translateUi("Gallery image added."));
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to add gallery image."));
      toast.error(msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function deleteMedia(item: Media) {
    if (!editable || busy) return;

    const isCover = item.role === "COVER";
    const confirmed = await confirm({
      title: translateUi(isCover ? "Remove cover photo" : "Delete gallery photo"),
      message: translateUi(
        isCover
          ? "Are you sure you want to remove the cover photo? A cover photo is required to publish this tour."
          : "Are you sure you want to remove this photo from the gallery?",
      ),
      confirmLabel: translateUi(isCover ? "Remove cover" : "Delete photo"),
      destructive: true,
    });

    if (!confirmed) return;

    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/platform/catalog/products/${encodeURIComponent(productId)}/media/${encodeURIComponent(item.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error(translateUi("Unable to remove image ({status}).", { status: response.status }));
      setMedia((current) => current.filter((existing) => existing.id !== item.id));
      if (item.role === "COVER") {
        setCoverDraft({ ...emptyDraft });
        setIsReplacingCover(false);
      }
      await completeSavedCallback(() => onSaved?.());
      toast.success(translateUi("Image removed."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to remove image."));
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function setAsCover(item: Media) {
    if (!productId || !editable || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/media/cover`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sourceUrl: item.sourceUrl,
          mimeType: item.mimeType,
          altText: item.altText,
          width: item.width,
          height: item.height,
          sortOrder: 0,
        }),
      });
      const saved = await readData<Media>(response);
      setMedia((current) => [...current.filter((m) => m.role !== "COVER"), saved]);
      await completeSavedCallback(() => onSaved?.());
      toast.success(translateUi("Selected photo is now the primary cover."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to update cover photo."));
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="product-media-editor" ref={node => { if (node) (node as CatalogEditorElement).__submitAsync = async () => {
      if (coverUploading || galleryUploading) { setError(translateUi("Wait for the photo upload to finish, then save your changes.")); return false; }
      if (isReplacingCover || !media.some(item => item.role === "COVER")) { if (!(await saveCover())) return false; }
      if (showAddGallery && !(await addGallery())) return false;
      return true;
    }; }} className="space-y-4">
      {!hideProductSelect && (
        <Card className="rounded-2xl border-[#e5e0d2] dark:border-white/10">
          <CardHeader>
            <CardTitle><T source="Product images" /></CardTitle>
            <CardDescription><T source="Upload photos from your device or specify public image links." /></CardDescription>
          </CardHeader>
          <CardContent>
            <label className="grid max-w-xl gap-1 text-sm font-medium">
              <span><T source="Product" /></span>
              <Select className={selectClass} value={productId} onChange={(event) => setProductId(event.target.value)}>
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {translateUi(item.name)} ({item.code})
                  </option>
                ))}
              </Select>
            </label>
          </CardContent>
        </Card>
      )}

      {error ? (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs sm:text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{translateUi(String(error ?? ""))}</span>
        </div>
      ) : null}

      {isMediaLoading ? (
        <div className="space-y-4 animate-in fade-in duration-200">
          <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center justify-between pb-3 border-b border-[#e5e0d2] dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <Skeleton className="size-8 rounded-xl" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-32 rounded-md" />
                  <Skeleton className="h-3 w-56 rounded-md" />
                </div>
              </div>
              <Skeleton className="h-6 w-36 rounded-full" />
            </div>
            <div className="flex flex-col sm:flex-row gap-5 sm:items-center">
              <div className="relative aspect-16/9 w-full sm:w-80 md:w-96 shrink-0 rounded-2xl overflow-hidden border border-[#e5e0d2] bg-muted dark:border-white/10">
                <div className="absolute inset-0 bg-muted/80 flex flex-col items-center justify-center gap-2.5">
                  <div className="flex size-10 items-center justify-center rounded-2xl bg-[#0b1329]/80 backdrop-blur-md border border-[#d4af37]/40 text-[#e6c55a] shadow-xl">
                    <LoaderCircle className="size-5 animate-spin text-[#d4af37]" />
                  </div>
                  <span className="rounded-full bg-[#0b1329]/85 backdrop-blur-xs px-2.5 py-0.5 text-[11px] font-semibold text-white/95 border border-white/10 shadow-xs">
                    <T source="Loading product media…" />
                  </span>
                </div>
                <div className="absolute inset-0 -translate-x-full animate-skeleton-shimmer bg-linear-to-r from-transparent via-white/25 dark:via-white/10 to-transparent" />
              </div>
              <div className="space-y-3 flex-1">
                <Skeleton className="h-3 w-28 rounded-md" />
                <Skeleton className="h-4 w-48 rounded-md" />
                <div className="flex gap-2 pt-2 border-t border-[#e5e0d2]/70 dark:border-white/10">
                  <Skeleton className="h-8 w-28 rounded-full" />
                  <Skeleton className="h-8 w-28 rounded-full" />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : product ? (
        <>
          {/* ============================================================== */}
          {/* SECTION 1: COVER PHOTO                                          */}
          {/* ============================================================== */}
          {isCoverConfigured && !isReplacingCover ? (
            <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e0d2] pb-3 dark:border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                    <ImageIcon className="size-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0b1329] dark:text-white">
                      <T source="Cover photo" />
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      <T source="Main hero image displayed on tour cards, partner listings, and vouchers." />
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                  <CheckCircle2 className="size-3.5" />
                  <T source="Cover photo configured" />
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-5 sm:items-center">
                <ModernImage
                  optimizePublic
                  sizes="(max-width: 639px) 90vw, 384px"
                  src={cover?.sourceUrl}
                  alt={cover?.altText || translateUi("Cover photo")}
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  containerClassName="relative aspect-16/9 w-full sm:w-80 md:w-96 shrink-0 rounded-2xl overflow-hidden border border-[#e5e0d2] bg-muted shadow-xs group dark:border-white/10"
                  loadingLabel={translateUi("Loading cover photo…")}
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />
                  <span className="absolute top-2.5 start-2.5 rounded-md bg-[#0b1329]/80 backdrop-blur-xs px-2 py-0.5 text-[10px] font-bold text-[#e6c55a] uppercase tracking-wider shadow-xs z-20">
                    <T source="Hero Cover" />
                  </span>
                  <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between text-[10px] font-mono text-white/90 z-20">
                    <span className="rounded bg-black/60 backdrop-blur-xs px-1.5 py-0.5 uppercase">
                      {cover?.mimeType?.replace("image/", "")}
                    </span>
                    {cover?.width && cover?.height && (
                      <span className="rounded bg-black/60 backdrop-blur-xs px-1.5 py-0.5">
                        {cover.width} × {cover.height}
                      </span>
                    )}
                  </div>
                </ModernImage>

                <div className="space-y-3 flex-1 min-w-0">
                  <div>
                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                      <T source="Alternative text / Caption" />
                    </p>
                    <p className="text-sm font-semibold text-[#0b1329] dark:text-white mt-1 break-words">
                      {cover?.altText ? <T source={cover.altText} /> : <span className="italic text-muted-foreground"><T source="No caption provided" /></span>}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e5e0d2]/70 dark:border-white/10">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!editable || busy}
                      onClick={() => {
                        setCoverDraft(toDraft(cover));
                        setIsReplacingCover(true);
                      }}
                      className="gap-1.5 text-xs font-bold rounded-full border-[#e5e0d2] hover:border-[#d4af37] dark:border-white/15"
                    >
                      <Pencil className="size-3.5" />
                      <T source="Replace photo" />
                    </Button>
                    <Button permission="tours.edit"
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!editable || busy}
                      onClick={() => cover && deleteMedia(cover)}
                      className="gap-1.5 text-xs font-semibold rounded-full text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5" />
                      <T source="Remove cover" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e0d2] pb-3 dark:border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                    <ImageIcon className="size-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0b1329] dark:text-white">
                      {isReplacingCover ? <T source="Replace cover photo" /> : <T source="Cover photo" />}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      <T source="A high-resolution cover photo is required to publish this tour." />
                    </p>
                  </div>
                </div>
                {isReplacingCover && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy || coverUploading}
                    onClick={() => setIsReplacingCover(false)}
                    className="gap-1 text-xs rounded-full"
                  >
                    <X className="size-3.5" />
                    <T source="Cancel" />
                  </Button>
                )}
              </div>

              <form
                id="product-cover-media-form"
                ref={(node) => {
                  if (node) {
                    (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () => saveCover();
                  }
                }}
                onSubmit={saveCover}
                className="space-y-4"
              >
                <MediaFields draft={coverDraft} onChange={setCoverDraft} disabled={!editable || busy} onUploadingChange={setCoverUploading} />
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e5e0d2]/70 dark:border-white/10">
                  {isReplacingCover && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!editable || busy || coverUploading}
                      onClick={() => setIsReplacingCover(false)}
                      className="text-xs font-semibold rounded-full border-[#e5e0d2] dark:border-white/15"
                    >
                      <T source="Cancel" />
                    </Button>
                  )}
                  <Button permission="tours.edit"
                    type="submit"
                    disabled={!editable || busy || coverUploading || !coverDraft.sourceUrl.trim()}
                    className="fp-primary-action text-xs font-bold rounded-full px-5"
                  >
                    {busy ? <T source="Saving…" /> : <T source="Save cover photo" />}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* ============================================================== */}
          {/* SECTION 2: GALLERY PHOTOS                                      */}
          {/* ============================================================== */}
          <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e0d2] pb-3 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                  <Sparkles className="size-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0b1329] dark:text-white">
                    <T source="Tour photo gallery" />
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    <T source="Optional gallery photos showcasing scenery, vehicles, meals, and highlights." />
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-muted/80 px-2.5 py-0.5 text-xs font-bold text-muted-foreground">
                  <T source="{count} / 30 photos" values={{ count: gallery.length }} />
                </span>
                <Button permission="tours.edit"
                  type="button"
                  size="sm"
                  disabled={gallery.length >= 30}
                  onClick={() => {
                    setGalleryDraft({ ...emptyDraft, sortOrder: String(gallery.length + 1) });
                    setShowAddGallery(true);
                  }}
                  className="fp-primary-action gap-1.5 text-xs font-bold rounded-full shadow-xs border-0"
                >
                  <Plus className="size-3.5" />
                  <T source="Add photo" />
                </Button>
              </div>
            </div>

            {gallery.length > 0 ? (
              <div className="grid gap-3.5 sm:gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {/* Gallery photo items */}
                {[...gallery].sort((a, b) => a.sortOrder - b.sortOrder).map((item) => (
                  <div
                    key={item.id}
                    className="group relative rounded-2xl border border-[#e5e0d2] bg-white overflow-hidden shadow-2xs hover:shadow-xs hover:border-[#d4af37]/60 transition-all dark:border-white/10 dark:bg-white/[0.03]"
                  >
                    <ModernImage
                      optimizePublic
                      sizes="(max-width: 639px) 90vw, (max-width: 1023px) 45vw, 300px"
                      src={item.sourceUrl}
                      alt={item.altText}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      containerClassName="aspect-4/3 w-full bg-muted overflow-hidden relative"
                      loadingLabel={translateUi("Loading photo…")}
                    >
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity" />
                      
                      {/* Sort order pill */}
                      <span className="absolute top-2 start-2 rounded-md bg-[#0b1329]/80 backdrop-blur-xs px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#e6c55a] z-20">
                        #{item.sortOrder}
                      </span>

                      {/* Quick Action Overlay Buttons */}
                      <div className="absolute top-2 end-2 flex items-center gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-20">
                        <button
                          type="button"
                          onClick={() => void setAsCover(item)}
                          disabled={!editable || busy}
                          title={translateUi("Set as primary cover")}
                          className="size-7 rounded-lg bg-black/70 backdrop-blur-xs text-white hover:text-[#e6c55a] hover:bg-black/90 flex items-center justify-center transition cursor-pointer"
                        >
                          <Star className="size-3.5" />
                        </button>
                        <Can permission="tours.edit"><button
                          type="button"
                          onClick={() => void deleteMedia(item)}
                          disabled={!editable || busy}
                          title={translateUi("Delete photo")}
                          className="size-7 rounded-lg bg-black/70 backdrop-blur-xs text-white hover:text-destructive hover:bg-black/90 flex items-center justify-center transition cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button></Can>
                      </div>
                    </ModernImage>
                    <div className="p-2.5 space-y-1">
                      <p className="text-xs font-semibold text-foreground truncate" title={item.altText}>
                        {item.altText ? item.altText : <span className="italic text-muted-foreground"><T source="Untitled" /></span>}
                      </p>
                      <div className="flex items-center justify-between pt-1 border-t border-[#e5e0d2]/60 dark:border-white/10 text-[10px] text-muted-foreground">
                        <button
                          type="button"
                          onClick={() => void setAsCover(item)}
                          disabled={!editable || busy}
                          className="text-[11px] font-semibold text-[#8a6d1f] dark:text-[#d4af37] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Star className="size-3" />
                          <T source="Set as cover" />
                        </button>
                        <Can permission="tours.edit"><button
                          type="button"
                          disabled={!editable || busy}
                          onClick={() => void deleteMedia(item)}
                          className="text-[11px] font-medium text-destructive hover:underline cursor-pointer"
                        >
                          <T source="Delete" />
                        </button></Can>
                      </div>
                    </div>
                  </div>
                ))}

                {/* Add Photo Tile: positioned next to the last photo */}
                {gallery.length < 30 && (
                  <Can permission="tours.edit"><button
                    type="button"
                    onClick={() => {
                      setGalleryDraft({ ...emptyDraft, sortOrder: String(gallery.length + 1) });
                      setShowAddGallery(true);
                    }}
                    className="flex flex-col items-center justify-center aspect-4/3 rounded-2xl border-2 border-dashed border-[#d4af37]/50 bg-[#faf9f5]/50 hover:bg-[#faf9f5] hover:border-[#d4af37] dark:bg-white/[0.02] dark:hover:bg-white/[0.05] transition-all cursor-pointer p-4 text-center group select-none shadow-2xs"
                  >
                    <div className="size-10 rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                      <Plus className="size-5" />
                    </div>
                    <span className="text-xs font-bold text-foreground"><T source="Add Photo" /></span>
                    <span className="text-[10px] text-muted-foreground mt-0.5"><T source="Upload from device or URL" /></span>
                  </button></Can>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#e5e0d2] bg-[#faf9f5]/50 p-8 text-center space-y-2 dark:border-white/10 dark:bg-white/[0.02]">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-[#d4af37]/15 mx-auto text-[#8a6d1f] dark:text-[#d4af37]">
                  <ImageIcon className="size-6" />
                </div>
                <p className="text-xs sm:text-sm font-bold text-[#0b1329] dark:text-white">
                  <T source="No gallery photos added yet" />
                </p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  <T source="Gallery photos showcase scenery, meals, vehicles, and key tour moments to boost bookings." />
                </p>
                <div className="pt-2">
                  <Button permission="tours.edit"
                    type="button"
                    size="sm"
                    onClick={() => {
                      setGalleryDraft({ ...emptyDraft, sortOrder: "1" });
                      setShowAddGallery(true);
                    }}
                    className="fp-primary-action rounded-full text-xs font-bold px-4 border-0"
                  >
                    <Plus className="size-3.5" />
                    <T source="Add first gallery photo" />
                  </Button>
                </div>
              </div>
            )}

            {/* Modern Pop-up Dialog for Adding Gallery Photo */}
            <DialogRoot open={showAddGallery} onOpenChange={value => { if (!busy && !galleryUploading) setShowAddGallery(value); }}>
              <DialogContent overlayClassName="z-[70]" className="z-[70] sm:max-w-xl">
                <DialogHeader className="border-b border-[#e5e0d2] dark:border-white/10 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="size-9 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                      <Sparkles className="size-4.5" />
                    </div>
                    <div>
                      <DialogTitle className="text-base font-bold text-foreground">
                        <T source="Add Photo to Gallery" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                        <T source="Upload high-resolution scenery, vehicles, meals, or highlights to showcase your tour." />
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>
                <form data-editor-independent id="product-add-gallery-form" onSubmit={addGallery}>
                  <DialogBody className="space-y-4 py-4">
                    <MediaFields draft={galleryDraft} onChange={setGalleryDraft} gallery disabled={!editable || busy} onUploadingChange={setGalleryUploading} />
                  </DialogBody>
                  <DialogFooter className="border-t border-[#e5e0d2] dark:border-white/10 pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || galleryUploading}
                      onClick={() => setShowAddGallery(false)}
                      className="rounded-xl border-[#e5e0d2] dark:border-white/10 font-semibold text-xs h-9"
                    >
                      <T source="Cancel" />
                    </Button>
                    <Button permission="tours.edit"
                      type="submit"
                      disabled={!editable || busy || galleryUploading || !galleryDraft.sourceUrl.trim()}
                      className="fp-primary-action font-bold text-xs rounded-xl h-9 px-5 gap-1.5 border-0 shadow-xs"
                    >
                      {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                      <T source="Add to gallery" />
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </DialogRoot>
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          <T source="Create a product to add images." />
        </div>
      )}
    </div>
  );
}
