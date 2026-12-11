"use client";
import { PrivateImage, PrivateFileLink } from "./private-file";
import { UploadPhotoTools } from "@/components/upload-photo-tools";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { useCan } from "@/components/access-provider";

import { useConfirm } from "@/components/confirmation-provider";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { validateDocumentRows, validateDocumentCheck, validateDocumentContext, validateDocumentMutation } from "@/lib/booking-requirements-validation";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { T, useT } from "@/components/localization-provider";
import { ReceiptPreviewDialog } from "@/components/receipt-preview-dialog";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/access-button";
import { toast } from "@/components/ui/toast";
import { localizedCode } from "./localized-code";
import { cn } from "@/lib/utils";
import {
  FileText,
  Image as ImageIcon,
  Eye,
  Download,
  UploadCloud,
  Trash2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  LoaderCircle,
  FileCheck,
  Lock,
} from "lucide-react";

export type DocumentRequirement = Readonly<{
  code: string;
  title: string;
  scope: "BOOKING" | "PASSENGER";
  isRequired: boolean;
  adultRequirement: "REQUIRED" | "OPTIONAL" | "NOT_REQUIRED";
  childRequirement: "REQUIRED" | "OPTIONAL" | "NOT_REQUIRED";
  infantRequirement: "REQUIRED" | "OPTIONAL" | "NOT_REQUIRED";
  allowMultiple: boolean;
  allowedMimeTypes: readonly string[];
  maxSizeBytes: number;
}>;

type DocumentRow = Readonly<{
  id: string;
  passengerOrdinal: number | null;
  originalFileName: string;
  mimeType: string;
  byteSize: number;
  requirement: { code: string; title: string };
  reviewStatus: "PENDING" | "APPROVED" | "REJECTED";
  reviewVersion: number; reviewedAt: string | null; reviewedBy: { name: string } | null;
  reviewReason: string | null;
  removalRequestedAt: string | null;
  purgeClaimedAt?: string | null; purgedAt?: string | null; unavailable?: boolean;
}>;

type MissingDocument = Readonly<{
  code: string;
  title: string;
  passengerOrdinal: number | null;
  passengerSlotLabel?: string | null;
}>;

export type PassengerSlotInfo = Readonly<{
  ordinal: number;
  type: "ADULT" | "CHILD" | "INFANT";
  typeIndex: number;
  label: string;
  name?: string | null | undefined;
}>;

const readData = readApiData;
function isImageDocument(doc: { mimeType: string; originalFileName: string }): boolean {
  if (doc.mimeType.startsWith("image/")) return true;
  const ext = doc.originalFileName.split(".").pop()?.toLowerCase() ?? "";
  return ["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext);
}


export function BookingDocumentPanel({
  base,
  draftId,
  onEnsureDraft,
  requirements,
  passengerCount,
  passengerSlots,
  confirmed = false,
  canEdit = true,
  refreshKey = 0,
  onChanged,
  onUploadStateChange,
  hideMissingAlert = false,
  onUploadLater,
  hasRequirementError = false,
  missingOnly = false,
}: Readonly<{
  /** Show only the documents that are still missing (used by the Missing details popup). */
  missingOnly?: boolean;
  base: string;
  draftId: string;
  onEnsureDraft?: (() => Promise<string | null>) | undefined;
  requirements: readonly DocumentRequirement[];
  passengerCount: number;
  passengerSlots?: readonly PassengerSlotInfo[];
  confirmed?: boolean;
  canEdit?: boolean;
  refreshKey?: number;
  onChanged?: (() => void) | undefined;
  onUploadStateChange?: ((state: { loading: boolean; busy: boolean; missingCount: number; uploadedCount: number }) => void) | undefined;
  hideMissingAlert?: boolean;
  onUploadLater?: (() => void) | undefined;
  hasRequirementError?: boolean;
}>) {
  const confirm = useConfirm();
  const canUpload = useCan("bookings.documents") && canEdit;
  const canReview = useCan("bookings.review_documents") && canEdit;
  const translateUi = useT();
  const [documents, setDocuments] = useState<readonly DocumentRow[]>([]);
  const [missingRequired, setMissingRequired] = useState<readonly MissingDocument[]>([]);
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [ordinals, setOrdinals] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingInfo, setUploadingInfo] = useState<{ code: string; name: string; size: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const [previewDoc, setPreviewDoc] = useState<DocumentRow | null>(null);
  const loadedDraftIdRef = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false), [retryKey, setRetryKey] = useState(0);
  const identity = useRef(`${base}:${draftId}`); identity.current = `${base}:${draftId}`;
  const savedChange = useRef<string | null>(null);
  const savedReloadMessage = "Change saved. Reload document details before continuing.";
  const admin = base.startsWith("/api/platform/");
  const requirementsKey = JSON.stringify(requirements.map(item => [item.code, item.scope, item.isRequired, item.adultRequirement, item.childRequirement, item.infantRequirement]));
  useEffect(() => {
    onUploadStateChange?.({
      loading: !loaded || Boolean(error),
      busy: Boolean(busy),
      missingCount: missingRequired.length,
      uploadedCount: documents.length,
    });
  }, [loaded, error, busy, missingRequired.length, documents.length, onUploadStateChange]);

  async function resources(id: string) {
    const [rows, check] = await Promise.all([
      fetch(`${base}/drafts/${encodeURIComponent(id)}/documents`, { cache: "no-store" }).then(readData<unknown>).then(value => validateDocumentRows<readonly DocumentRow[]>(value)),
      fetch(`${base}/drafts/${encodeURIComponent(id)}/document-check`, { cache: "no-store" }).then(readData<unknown>).then(value => validateDocumentCheck<{ missingRequired: readonly MissingDocument[] }>(value)),
    ]); return { rows, check };
  }
  async function refresh(id: string) {
    const key = `${base}:${id}`;
    try {
      const { rows, check } = await resources(id);
      if (identity.current === key) {
        loadedDraftIdRef.current = key;
        setDocuments(rows);
        setMissingRequired(check.missingRequired);
        setLoaded(true);
        savedChange.current = null;
        setError(null);
      }
      return true;
    } catch {
      if (identity.current === key) {
        setError(savedReloadMessage);
      }
      return false;
    }
  }
  useEffect(() => {
    let active = true;
    setError(null);
    if (draftId) {
      const isNewDraft = loadedDraftIdRef.current !== `${base}:${draftId}`;
      if (isNewDraft) {
        setLoaded(false);
        setDocuments([]);
        setMissingRequired([]);
      }
      void resources(draftId)
        .then(({ rows, check }) => {
          if (active) {
            loadedDraftIdRef.current = `${base}:${draftId}`;
            setDocuments(rows);
            setMissingRequired(check.missingRequired);
            setLoaded(true);
            savedChange.current = null;
            setError(null);
          }
        })
        .catch((cause: unknown) => {
          if (active) setError(savedChange.current === identity.current ? savedReloadMessage : requestErrorMessage(cause, "Unable to load booking documents."));
        });
    } else {
      loadedDraftIdRef.current = null;
      setDocuments([]);
      setMissingRequired(
        requirements
          .filter(
            (req) =>
              req.isRequired ||
              req.adultRequirement === "REQUIRED" ||
              req.childRequirement === "REQUIRED" ||
              req.infantRequirement === "REQUIRED"
          )
          .map((req) => ({
            code: req.code,
            title: req.title,
            passengerOrdinal: null,
          }))
      );
      setLoaded(true);
    }
    return () => {
      active = false;
    };
  }, [base, draftId, refreshKey, retryKey, requirementsKey]);

  async function upload(requirement: DocumentRequirement, chosenFile?: File) {
    const file = chosenFile || files[requirement.code];
    let effectiveDraftId = draftId;
    if (!effectiveDraftId && onEnsureDraft) {
      setBusy(requirement.code);
      try {
        effectiveDraftId = (await onEnsureDraft()) ?? "";
      } catch (cause) {
        setBusy(null);
        const msg = requestErrorMessage(cause, "Unable to prepare booking draft for upload.");
        toast.error(msg);
        return;
      }
    }
    if (!effectiveDraftId) {
      setBusy(null);
      return;
    }

    if (!file) {
      fileInputs.current[requirement.code]?.click();
      return;
    }

    if (file.size > requirement.maxSizeBytes) {
      const maxMb = (requirement.maxSizeBytes / 1048576).toFixed(1);
      const msg = translateUi("File size exceeds the limit ({limit} MB).", { limit: maxMb });
      toast.error(msg);
      return;
    }

    // Check mime type or file extension
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const allowedExts = ["pdf", "png", "jpg", "jpeg", "webp"];
    if (ext && !allowedExts.includes(ext)) {
      const msg = translateUi("Please choose an allowed file type (PDF, PNG, JPEG, WEBP).");
      toast.error(msg);
      return;
    }

    setBusy(requirement.code);
    setUploadingInfo({ code: requirement.code, name: file.name, size: file.size });
    setError(null);
    try {
      const mime = file.type || (ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : "image/jpeg");
      const headers: Record<string, string> = {
        "content-type": mime,
        "x-document-code": requirement.code,
        "x-file-name": encodeURIComponent(file.name),
      };
      if (requirement.scope === "PASSENGER") {
        headers["x-passenger-ordinal"] = String(selectedOrdinal(requirement));
      }

      validateDocumentMutation(await readData<unknown>(
        await fetch(`${base}/drafts/${encodeURIComponent(effectiveDraftId)}/documents`, {
          method: "POST",
          headers,
          body: file,
          onUploadProgress: setUploadProgress,
        })
      ));

      setFiles((current) => ({ ...current, [requirement.code]: null }));
      const input = fileInputs.current[requirement.code];
      if (input) input.value = "";

      savedChange.current = `${base}:${effectiveDraftId}`;
      if (!await refresh(effectiveDraftId)) { toast.info(translateUi(savedReloadMessage), { title: translateUi("Change saved") }); return; }
      await completeSavedCallback(() => onChanged?.());

      const msg =
        confirmed && !admin
          ? translateUi("Document uploaded successfully.")
          : translateUi("{title} uploaded successfully.", { title: translateUi(requirement.title) });
      toast.success(msg, { title: translateUi("Document Uploaded") });
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to upload document.");
      toast.error(msg, { title: translateUi("Upload Error") });
    } finally {
      setBusy(null);
      setUploadingInfo(null);
      setUploadProgress(0);
    }
  }

  async function remove(document: DocumentRow) {
    if (!draftId) return;
    const ok = await confirm({
      message: translateUi("Remove {filename} from this booking?", { filename: document.originalFileName }),
    });
    if (!ok) return;

    setBusy(document.id);
    setError(null);
    try {
      const response = await fetch(
        `${base}/drafts/${encodeURIComponent(draftId)}/documents/${encodeURIComponent(document.id)}`,
        { method: "DELETE" }
      );
      if (response.status !== 204) { await readData<unknown>(response); throw new Error("The service returned invalid document details. Reload before continuing."); }
      savedChange.current = `${base}:${draftId}`;
      if (!await refresh(draftId)) { toast.info(translateUi(savedReloadMessage), { title: translateUi("Change saved") }); return; }
      await completeSavedCallback(() => onChanged?.());
      const msg =
        confirmed && !admin
          ? translateUi("Document removed from the booking.")
          : translateUi("Document removed from the booking.");
      toast.success(msg, { title: translateUi("Document Removed") });
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to remove document.");
      toast.error(msg, { title: translateUi("Removal Error") });
    } finally {
      setBusy(null);
      setUploadingInfo(null);
    }
  }

  async function review(document: DocumentRow, approved: boolean, removal: boolean, specificReason?: string) {
    const effectiveReason = (specificReason ?? reviewReasons[document.id] ?? reviewReason).trim();
    if (effectiveReason.length < 10) return;
    setBusy(document.id);
    setError(null);
    try {
      await fetch(
        `${base}/drafts/${encodeURIComponent(draftId)}/documents/${encodeURIComponent(document.id)}/review`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: `${approved ? "APPROVE" : "REJECT"}_${removal ? "REMOVAL" : "UPLOAD"}`,
            reason: effectiveReason, reviewVersion: document.reviewVersion,
          }),
        }
      ).then(readData<unknown>).then(validateDocumentMutation);
      savedChange.current = `${base}:${draftId}`;
      if (!await refresh(draftId)) { toast.info(translateUi(savedReloadMessage), { title: translateUi("Change saved") }); return; }
      await completeSavedCallback(() => onChanged?.());
      setReviewReasons((prev) => {
        const next = { ...prev };
        delete next[document.id];
        return next;
      });
      setReviewReason("");
      toast.success(translateUi("Document review saved."), {
        title: translateUi("Review Saved"),
      });
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to review document.");
      toast.error(msg, { title: translateUi("Review Error") });
    } finally {
      setBusy(null);
      setUploadingInfo(null);
    }
  }

  function getSlotLabel(ordinal: number | null): string {
    if (ordinal === null) return "";
    const slot = passengerSlots?.find((s) => s.ordinal === ordinal);
    return slot
      ? `${translateUi(
          slot.type === "ADULT" ? "Adult {number}" : slot.type === "CHILD" ? "Child {number}" : "Infant {number}",
          { number: slot.typeIndex }
        )}${slot.name ? ` · ${slot.name}` : ""}`
      : `${translateUi("Passenger")} ${ordinal + 1}`;
  }

  function eligibleSlots(item: DocumentRequirement) {
    return passengerSlots?.filter(
      (slot) =>
        (slot.type === "ADULT"
          ? item.adultRequirement
          : slot.type === "CHILD"
          ? item.childRequirement
          : item.infantRequirement) !== "NOT_REQUIRED"
    );
  }

  function selectedOrdinal(item: DocumentRequirement) {
    const slots = eligibleSlots(item);
    const current = ordinals[item.code];
    return slots ? slots.find((slot) => slot.ordinal === current)?.ordinal ?? slots[0]?.ordinal ?? 0 : current ?? 0;
  }

  return (
    <div className="space-y-4 min-w-0">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive flex flex-wrap items-center gap-2"
        >
          <AlertTriangle className="size-4 shrink-0" />
          <span>{translateUi(String(error ?? ""))}</span><Button size="sm" variant="outline" disabled={busy !== null} onClick={() => { setRetryKey(value => value + 1); onChanged?.(); }}><T source="Reload document details" /></Button>
        </div>
      )}

      {!loaded && !error && draftId && <p role="status"><T source="Loading booking documents…" /></p>}
      {!canEdit && (
        <p className="text-[11px] text-muted-foreground hidden sm:block">
          <T source="Documents are read-only. Changes are unavailable during pending cancellation, after cancellation, or after the tour time slot starts." />
        </p>
      )}




      {draftId && missingRequired.length > 0 && !hideMissingAlert && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
          <p className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <T source="Required documents still missing (" />
              {missingRequired.length})
            </span>
          </p>
          <ul className="list-inside list-disc space-y-0.5 pl-1 opacity-90">
            {missingRequired.map((item) => (
              <li key={`${item.code}-${item.passengerOrdinal ?? "booking"}`}>
                {translateUi(item.title)}
                {item.passengerOrdinal === null ? "" : <T source={"· {value0}"} values={{ value0: (getSlotLabel(item.passengerOrdinal)) }} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      {loaded && !error && requirements.length === 0 && (
        <p className="text-xs text-muted-foreground">
          <T source="No document rules for this product." />
        </p>
      )}

      {/* DOCUMENT CARDS */}
      {(() => {
        const visibleRequirements = requirements.filter(
          (item) => (item.scope !== "PASSENGER" || !passengerSlots || !!eligibleSlots(item)?.length) && (!missingOnly || !missingRequired.length || missingRequired.some((missing) => missing.code === item.code))
        );
        const lastRequiredCode = [...visibleRequirements].reverse().find((it) => it.isRequired)?.code;

        return visibleRequirements.map((item) => {
          const uploaded = documents.filter((document) => document.requirement.code === item.code);
          const selectedSlot = passengerSlots?.find((slot) => slot.ordinal === selectedOrdinal(item));
          const selectedFile = files[item.code];
          const isSingleUploaded = !item.allowMultiple && uploaded.some(document => document.reviewStatus !== "REJECTED" && (item.scope === "BOOKING" || document.passengerOrdinal === selectedOrdinal(item)));

          return (
            <div key={item.code} className="space-y-3.5 rounded-2xl border border-border bg-card p-4 text-xs shadow-2xs">
              {/* Card Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-bold text-sm tracking-tight text-foreground">
                      {translateUi(item.title.replace(/^(optional|required)\s+/i, ""))}
                    </h4>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        item.isRequired
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {item.scope === "PASSENGER" ? (
                        <T source="By traveler type" />
                      ) : item.isRequired ? (
                        <T source="Required" />
                      ) : (
                        <T source="Optional" />
                      )}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {item.scope === "PASSENGER" ? (
                      <span>
                        <T source="Each passenger" />
                        {item.adultRequirement && (
                          <>
                            {" "}
                            <T
                              source="(Adult: {value0}, Child: {value1}, Infant: {value2})"
                              values={{
                                value0: localizedCode(item.adultRequirement, translateUi),
                                value1: localizedCode(item.childRequirement, translateUi),
                                value2: localizedCode(item.infantRequirement, translateUi),
                              }}
                            />
                          </>
                        )}
                      </span>
                    ) : (
                      <T source="Booking" />
                    )}{" "}
                    · {item.allowMultiple ? <T source={"Multiple files allowed"} /> : <T source={"One file"} />}{" "}<T source={"· Maximum"} />{" "}{(item.maxSizeBytes / 1048576).toFixed(1)}{" "}<T source={"MB per file ·"} />{" "}
                    {item.allowedMimeTypes
                      .map((type) => type.replace("application/", "").replace("image/", "").toUpperCase())
                      .join(", ")}
                  </p>
                </div>
              </div>

              {/* Uploaded Documents List */}
              {item.scope === "BOOKING" && <p className="text-muted-foreground hidden sm:block"><T source="One Booking document covers all applicable travelers." /></p>}
              {uploaded.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <FileCheck className="size-3 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      <T source="Uploaded Files" /> ({uploaded.length})
                    </span>
                  </span>
                  <div className="grid gap-2">
                    {uploaded.map((document) => {
                      const isPdf = document.mimeType.includes("pdf");
                      const isImg = isImageDocument(document);
                      const currentReason = reviewReasons[document.id] ?? "";
                      return (
                        <div
                          key={document.id}
                          className="rounded-2xl border border-border/80 bg-muted/25 p-3.5 transition-colors hover:bg-muted/40 space-y-3 shadow-2xs"
                        >
                          {/* Header row: File details & Status badges */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={`size-8.5 rounded-xl grid place-items-center shrink-0 border ${
                                isImg
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                  : "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20"
                              }`}>
                                {isPdf ? <FileText className="size-4" /> : <ImageIcon className="size-4" />}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <p className="font-bold text-xs text-foreground truncate" title={document.originalFileName}>
                                  {document.originalFileName}
                                </p>
                                <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                                  <span>{(document.byteSize / 1048576).toFixed(2)} <T source="MB" /></span>
                                  {document.passengerOrdinal !== null && (
                                    <>
                                      <span>·</span>
                                      <span className="font-semibold text-foreground/80">{getSlotLabel(document.passengerOrdinal)}</span>
                                    </>
                                  )}
                                  {document.requirement?.title && (
                                    <>
                                      <span>·</span>
                                      <span className="truncate max-w-[150px]">{translateUi(document.requirement.title)}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto shrink-0">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  document.reviewStatus === "APPROVED"
                                    ? document.reviewedBy
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                      : "bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30"
                                    : document.reviewStatus === "REJECTED"
                                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30"
                                }`}
                              >
                                {document.reviewStatus === "APPROVED" ? (
                                  document.reviewedBy ? (
                                    <CheckCircle2 className="size-2.5" />
                                  ) : (
                                    <FileCheck className="size-2.5" />
                                  )
                                ) : document.reviewStatus === "REJECTED" ? (
                                  <AlertTriangle className="size-2.5" />
                                ) : (
                                  <Clock className="size-2.5" />
                                )}
                                <span>
                                  {document.reviewStatus === "PENDING"
                                    ? translateUi("Awaiting admin review")
                                    : document.reviewStatus === "REJECTED"
                                    ? translateUi("Rejected")
                                    : document.reviewedBy
                                    ? translateUi("Verified by Staff")
                                    : translateUi("File Accepted")}
                                </span>
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                {isImg ? <T source="Image Evidence" /> : <T source="PDF Document" />}
                              </span>
                            </div>
                          </div>

                          {/* Interactive Image Preview Box (Matches Deposit Proof UI) */}
                          {isImg && !document.unavailable && !document.purgeClaimedAt && !document.purgedAt && (
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => setPreviewDoc(document)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setPreviewDoc(document);
                                }
                              }}
                              className="group relative cursor-pointer overflow-hidden rounded-xl border border-border/80 bg-black/5 dark:bg-black/40 flex items-center justify-center min-h-[140px] max-h-[220px] transition hover:border-primary/50 shadow-2xs"
                            >
                              <PrivateImage
                                src={`${base}/drafts/${encodeURIComponent(draftId)}/documents/${encodeURIComponent(document.id)}?preview=1&edge=480`}
                                loading="lazy"
                                alt={document.originalFileName}
                                className="max-h-[200px] max-w-full object-contain rounded-lg transition duration-200 group-hover:scale-105"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background text-foreground text-xs font-bold shadow-md">
                                  <Eye className="size-3.5 text-primary" />
                                  <T source="Click to Preview Image" />
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Review Info (if reviewed) */}
                          {document.reviewReason && (
                            <p
                              className={cn(
                                "break-words text-xs p-2 rounded-lg border flex items-start gap-1.5",
                                document.reviewStatus === "APPROVED"
                                  ? "text-emerald-800 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/20"
                                  : document.reviewStatus === "REJECTED"
                                  ? "text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/20"
                                  : "text-amber-800 dark:text-amber-300 bg-amber-500/10 border-amber-500/20"
                              )}
                            >
                              {document.reviewStatus === "APPROVED" ? (
                                <CheckCircle2 className="size-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                              ) : document.reviewStatus === "REJECTED" ? (
                                <AlertTriangle className="size-3.5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                              ) : null}
                              <span>
                                <strong>{translateUi("Document review reason")}:</strong> {document.reviewReason}
                              </span>
                            </p>
                          )}
                          {document.reviewedAt && (
                            <p className="text-[11px] text-muted-foreground">
                              {translateUi("Reviewed by")}: {document.reviewedBy?.name} · {uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(document.reviewedAt))}
                            </p>
                          )}

                          {/* Action Buttons: Preview Image & Download */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-center gap-2">
                              {isImg && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setPreviewDoc(document)}
                                  className="h-8 text-xs font-semibold gap-1.5 shadow-2xs text-primary hover:bg-primary/10"
                                >
                                  <Eye className="size-3.5" />
                                  <span><T source="Preview Image" /></span>
                                </Button>
                              )}

                              <Button
                                permission="bookings.documents"
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                                asChild
                              >
                                <PrivateFileLink
                                  href={`${base}/drafts/${encodeURIComponent(draftId)}/documents/${encodeURIComponent(
                                    document.id
                                  )}`}
                                  download={document.originalFileName}
                                  nativeDownload={document.mimeType === "application/pdf" && document.byteSize >= 1024 * 1024}
                                  title={translateUi("Download document")}
                                >
                                  <Download className="size-3.5 text-muted-foreground" />
                                  <span><T source="Download Receipt" /></span>
                                </PrivateFileLink>
                              </Button>
                            </div>

                            {canUpload && (
                              <Button
                                permission="bookings.documents"
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy !== null || Boolean(document.removalRequestedAt)}
                                onClick={() => void remove(document)}
                                className="h-8 rounded-lg px-2.5 text-xs font-semibold gap-1 text-destructive hover:bg-destructive/10"
                              >
                                <Trash2 className="size-3.5" />
                                <span><T source="Remove" /></span>
                              </Button>
                            )}
                          </div>

                          {/* Admin Review Reason & Actions in place */}
                          {confirmed && admin && canReview && (document.removalRequestedAt || document.reviewStatus !== "REJECTED") && (
                            <div className="mt-2.5 pt-2.5 border-t border-border/60 space-y-1.5">
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                <input
                                  type="text"
                                  className="h-8 flex-1 rounded-lg border border-input bg-background px-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                                  placeholder={translateUi("Enter reason for approval or rejection (at least 10 characters)...")}
                                  value={currentReason}
                                  maxLength={1000}
                                  onChange={(event) =>
                                    setReviewReasons((prev) => ({ ...prev, [document.id]: event.target.value }))
                                  }
                                />
                                <div className="flex items-center gap-1.5 shrink-0 justify-end">
                                  {(!document.reviewStatus || document.reviewStatus === "PENDING" || !document.reviewedBy || document.removalRequestedAt) && (
                                    <Button
                                      permission="bookings.review_documents"
                                      type="button"
                                      size="sm"
                                      disabled={busy !== null || currentReason.trim().length < 10}
                                      onClick={() =>
                                        void review(document, true, Boolean(document.removalRequestedAt), currentReason)
                                      }
                                      className="h-8 rounded-full px-3.5 text-[11px] font-bold border border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200 transition-colors"
                                    >
                                      <T source={document.removalRequestedAt ? "Approve removal" : !document.reviewedBy ? "Verify Content" : "Approve"} />
                                    </Button>
                                  )}
                                  <Button
                                    permission="bookings.review_documents"
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={busy !== null || currentReason.trim().length < 10}
                                    onClick={() =>
                                      void review(document, false, Boolean(document.removalRequestedAt), currentReason)
                                    }
                                    className="h-8 rounded-full px-3.5 text-[11px] font-bold border-rose-300 bg-rose-100 text-rose-800 hover:bg-rose-200 hover:text-rose-800 transition-colors"
                                  >
                                    <T source="Reject" />
                                  </Button>
                                </div>
                              </div>
                              {currentReason.trim().length > 0 && currentReason.trim().length < 10 && (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium px-0.5">
                                  <T
                                    source="Minimum 10 characters required for document review reason ({chars}/10)."
                                    values={{ chars: currentReason.trim().length }}
                                  />
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {canUpload && loaded && !error && <div className="flex flex-wrap gap-2">                      {/* Passenger Selector */}
                      {item.scope === "PASSENGER" && (
                        <div className="space-y-1">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            <T source="Select Passenger" />
                          </span>
                          <Select
                            aria-label={translateUi("Select Passenger")}
                            className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                            value={selectedOrdinal(item)}
                            onChange={(event) =>
                              setOrdinals((current) => ({ ...current, [item.code]: Number(event.target.value) }))
                            }
                            disabled={busy !== null || passengerCount === 0}
                          >
                            {passengerSlots && passengerSlots.length > 0
                              ? eligibleSlots(item)?.map((slot) => (
                                  <option key={slot.ordinal} value={slot.ordinal}>
                                    {getSlotLabel(slot.ordinal)}
                                  </option>
                                ))
                              : Array.from({ length: passengerCount }, (_, index) => (
                                  <option key={index} value={index}>
                                    {translateUi("Passenger {number}", { number: index + 1 })}
                                  </option>
                                ))}
                          </Select>
                          {selectedSlot && (
                            <span className="text-[10px] text-muted-foreground block">
                              {localizedCode(
                                selectedSlot.type === "ADULT"
                                  ? item.adultRequirement
                                  : selectedSlot.type === "CHILD"
                                  ? item.childRequirement
                                  : item.infantRequirement,
                                translateUi
                              )}
                            </span>
                          )}
                        </div>
                      )}

</div>}
              {/* Upload Controls */}
              {(draftId || onEnsureDraft) && canUpload && loaded && !error && (
                <div className="pt-1">
                  {isSingleUploaded ? (
                    <div className="rounded-xl border border-border/70 bg-muted/20 p-2.5 text-[11px] text-muted-foreground flex items-center justify-between">
                      <span>
                        <T source="File already uploaded. To replace it, remove the file above first." />
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Hidden File Input */}
                      <input
                        ref={(input) => {
                          fileInputs.current[item.code] = input;
                        }}
                        type="file"
                        accept={item.allowedMimeTypes.join(",")}
                        className="hidden"
                        onChange={(event) => {
                          const chosen = event.target.files?.[0] ?? null;
                          if (chosen) {
                            setError(null);
                            setFiles(current => ({ ...current, [item.code]: chosen }));
                          }
                        }}
                        disabled={busy !== null}
                      />

                      {selectedFile && busy !== item.code && <div className="w-full space-y-2 rounded-xl border border-border p-3">
                        <p className="break-all text-xs font-medium">{selectedFile.name}</p>
                        <UploadPhotoTools file={selectedFile} disabled={busy !== null} onBusyChange={value => setBusy(value ? `${item.code}:photo` : null)} onChange={file => setFiles(current => ({ ...current, [item.code]: file }))} />
                        <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={busy !== null} onClick={() => void upload(item)}><T source="Upload selected document" /></Button>
                          <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => { setFiles(current => ({ ...current, [item.code]: null })); const input = fileInputs.current[item.code]; if (input) input.value = ""; }}><T source="Cancel selection" /></Button></div>
                      </div>}
                      {busy === item.code ? (
                        <div className="w-full max-w-sm rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 motion-safe:animate-in motion-safe:fade-in-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="size-8 rounded-lg bg-primary/10 text-primary grid place-items-center shrink-0">
                                <UploadCloud className="size-4 animate-bounce" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground text-xs truncate">
                                  {uploadingInfo?.name || translateUi("Uploading document…")}
                                </p>
                                <p className="text-[10px] text-muted-foreground">
                                  {uploadingInfo && <span className="font-mono">{(uploadingInfo.size / 1048576).toFixed(1)} <T source="MB" /> · </span>}
                                  <T source="Uploading document…" />
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary flex items-center gap-1">
                              <LoaderCircle className="size-2.5 animate-spin" />
                              <T source="Uploading" />
                            </span>
                          </div>
                          <progress className="h-2 w-full" max={100} value={uploadProgress} aria-label={translateUi("Uploading")} />
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy !== null || (item.scope === "PASSENGER" && passengerCount === 0)}
                              onClick={() => fileInputs.current[item.code]?.click()}
                              className="h-8 text-xs font-medium gap-1.5 rounded-lg border-dashed hover:border-primary/50"
                            >
                              <UploadCloud className="size-3.5 text-primary" />
                              <span><T source="Choose Document File" /></span>
                            </Button>
                            <span className="text-[10px] text-muted-foreground">
                              <T source="Select PDF or Image to upload" />
                            </span>
                          </div>

                          {onUploadLater && item.code === lastRequiredCode && (
                            <div
                              className={cn(
                                "flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-border/60 transition-all rounded-lg p-2.5 -mx-1",
                                hasRequirementError && "border border-amber-500/50 bg-amber-500/10 ring-2 ring-amber-500/20"
                              )}
                            >
                              <p className="text-[11px] text-muted-foreground dark:text-amber-300/80 leading-relaxed font-medium">
                                <T source="Don't have documents ready? You can skip uploading now and submit them up to 12 hours before the tour." />
                              </p>
                              <button
                                type="button"
                                onClick={onUploadLater}
                                className={cn(
                                  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all shadow-2xs shrink-0 cursor-pointer self-start sm:self-auto",
                                  hasRequirementError
                                    ? "bg-amber-600 text-white hover:bg-amber-700 shadow-amber-500/25 ring-2 ring-amber-400/50"
                                    : "border border-amber-600/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200"
                                )}
                              >
                                <Clock className="size-3.5 text-amber-600" />
                                <T source="Upload later (due 12h prior)" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        });
      })()}

      {/* Modern High-Resolution Image Preview Lightbox (Matches Deposit Proof Preview) */}
      <ReceiptPreviewDialog
        open={Boolean(previewDoc)}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
        info={
          previewDoc
            ? {
                url: `${base}/drafts/${encodeURIComponent(draftId)}/documents/${encodeURIComponent(
                  previewDoc.id
                )}`,
                title: previewDoc.originalFileName,
                originalFileName: previewDoc.originalFileName,
                mimeType: previewDoc.mimeType,
                previewEdge: 480,
                nativeDownload: previewDoc.mimeType === "application/pdf" && previewDoc.byteSize >= 1024 * 1024,
                reference:
                  previewDoc.passengerOrdinal !== null
                    ? getSlotLabel(previewDoc.passengerOrdinal)
                    : undefined,
                subtitle: translateUi(previewDoc.requirement.title),
                badge:
                  previewDoc.reviewStatus === "APPROVED"
                    ? previewDoc.reviewedBy?.name
                      ? translateUi("Verified by Staff")
                      : translateUi("File Accepted")
                    : previewDoc.reviewStatus === "REJECTED"
                    ? translateUi("Rejected")
                    : translateUi("Awaiting admin review"),
                badgeVariant:
                  previewDoc.reviewStatus === "APPROVED"
                    ? "success"
                    : previewDoc.reviewStatus === "REJECTED"
                    ? "destructive"
                    : "warning",
                reviewedBy: previewDoc.reviewedBy?.name,
                reviewedAt: previewDoc.reviewedAt
                  ? uiDateTimeFormat(currentUiLocale(), {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(previewDoc.reviewedAt))
                  : undefined,
                byteSize: previewDoc.byteSize,
              }
            : null
        }
      />
    </div>
  );
}

export function BookingDocumentsWorkspace({
  base,
  bookingId,
  refreshKey = 0,
  onChanged,
  hideMissingAlert = false,
  initialContext,
  missingOnly = false,
}: Readonly<{
  base: string;
  bookingId: string;
  refreshKey?: number;
  onChanged?: (() => void) | undefined;
  hideMissingAlert?: boolean;
  initialContext?: {
    requirements: readonly DocumentRequirement[];
    passengerCount: number;
    passengerSlots?: readonly PassengerSlotInfo[];
    confirmed: boolean;
    canEdit: boolean;
  } | undefined;
  missingOnly?: boolean;
}>) {
  const translateUi = useT();
  const canManage = useCan("bookings.documents"), canReview = useCan("bookings.review_documents");
  const contextKey = `${base}:${bookingId}`;
  const [context, setContext] = useState<{
    requirements: readonly DocumentRequirement[];
    passengerCount: number;
    passengerSlots?: readonly PassengerSlotInfo[];
    confirmed: boolean;
    canEdit: boolean;
  } | null>(initialContext ?? null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const contextIdentity = useRef(initialContext ? contextKey : "");

  useEffect(() => {
    let active = true;
    setError(null);
    fetch(`${base}/drafts/${encodeURIComponent(bookingId)}/document-context`, { cache: "no-store" })
      .then(readData<unknown>).then(value => validateDocumentContext<NonNullable<typeof context>>(value))
      .then((result) => {
        if (active) { contextIdentity.current = contextKey; setContext(result); }
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load document rules."));
      });
    return () => {
      active = false;
    };
  }, [base, bookingId, refreshKey, reload]);

  if (error) {
    return (
      <section id="booking-document-upload" tabIndex={-1} role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
        {translateUi(error)}<Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}><T source="Reload document details" /></Button>
      </section>
    );
  }

  if (!context || contextIdentity.current !== contextKey) {
    return (
      <section
        id="booking-document-upload"
        tabIndex={-1}
        role="status"
        aria-label={translateUi("Loading booking documents…")}
        className="space-y-3 sm:space-y-4 animate-pulse motion-safe:duration-200"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="size-4 rounded-md bg-primary/30" />
            <div className="h-4 w-36 rounded-md bg-muted/70" />
            <span className="sr-only"><T source="Loading booking documents…" /></span>
          </div>
        </div>
        <div className="space-y-3.5 rounded-2xl border border-border/70 bg-card/60 p-4 text-xs shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-3">
            <div className="space-y-1.5">
              <div className="h-4 w-48 rounded-md bg-muted/70" />
              <div className="h-3 w-64 rounded-md bg-muted/50" />
            </div>
            <div className="h-5 w-16 rounded-full bg-muted/60" />
          </div>
          <div className="h-9 w-40 rounded-xl bg-muted/60" />
        </div>
      </section>
    );
  }

  if (context.requirements.length === 0) {
    return null;
  }

  return (
    <section id="booking-document-upload" tabIndex={-1} className="space-y-3 sm:space-y-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
      <div className="flex items-center justify-between gap-2" hidden={missingOnly}>
        <h3 className="font-bold text-sm tracking-tight text-foreground flex items-center gap-1.5">
          <FileText className="size-4 text-primary" />
          <span><T source="Booking documents" /></span>
        </h3>
        {(!context.canEdit || !canManage && !canReview) && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted/80 px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground border border-border/50">
            <Lock className="size-2.5" />
            <span><T source="Read-only" /></span>
          </span>
        )}
      </div>
      {context.canEdit && canManage && !missingOnly && (
        <p className="text-xs text-muted-foreground hidden sm:block mt-0.5">
          <T source="Documents may be attached before the tour time slot. Changes save directly and notify admin." />
        </p>
      )}

      <BookingDocumentPanel key={`${base}:${bookingId}`}
        base={base}
        draftId={bookingId}
        {...context}
        hideMissingAlert={hideMissingAlert}
        refreshKey={refreshKey}
        onChanged={onChanged}
        missingOnly={missingOnly}
      />
    </section>
  );
}
