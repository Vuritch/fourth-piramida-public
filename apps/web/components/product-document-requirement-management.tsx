"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import { NumericDraftInput } from "@/components/ui/numeric-draft-input";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { T, useT } from "@/components/localization-provider";
import { useEffect, useState } from "react";
import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { Badge } from "@/components/ui/badge";
import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";
import {
  FileText,
  Plus,
  Trash2,
  Save,
  Check,
  CheckCircle2,
  LoaderCircle,
  FileCheck,
  Shield,
  Layers,
  AlertCircle,
} from "lucide-react";

type Product = Readonly<{ id: string; code: string; name: string; status: string }>;
type MimeType = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
export type RequirementLevel = "REQUIRED" | "OPTIONAL" | "NOT_REQUIRED";
type Requirement = {
  localizedTitle?: string;
  code: string;
  title: string;
  scope: "BOOKING" | "PASSENGER";
  isRequired: boolean;
  adultRequirement: RequirementLevel;
  childRequirement: RequirementLevel;
  infantRequirement: RequirementLevel;
  allowMultiple: boolean;
  allowedMimeTypes: MimeType[];
  maxSizeBytes: number;
  visibility: "PARTNER_AND_PLATFORM" | "PLATFORM_ONLY";
  isActive: boolean;
  sortOrder: number;
};

const mimeLabels: Readonly<Record<MimeType, string>> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};
const mimeTypes = Object.keys(mimeLabels) as MimeType[];
const selectClass = "h-9 w-full rounded-lg border border-input bg-background px-3 text-xs";
const readData = readApiData;

export function ProductDocumentRequirementManagement({
  initialProductId,
  hideProductSelect = false,
  embedded = false,
  onDirtyChange,
  onSaved,
  onBusyChange,
}: Readonly<{
  initialProductId?: string | undefined;
  hideProductSelect?: boolean | undefined;
  embedded?: boolean | undefined;
  onDirtyChange?: ((dirty: boolean) => void) | undefined;
  onSaved?: (() => void) | undefined;
  onBusyChange?: ((busy: boolean) => void) | undefined;
}> = {}) {
  const translateUi = useT();
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [loadedId, setLoadedId] = useState("");
  const [items, setItems] = useState<Requirement[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(
      `/api/platform/catalog/products/lookup${
        initialProductId ? `?productId=${encodeURIComponent(initialProductId)}` : ""
      }`,
      { cache: "no-store" }
    )
      .then(readData<readonly Product[]>)
      .then((rows) => {
        if (active) {
          setProducts(rows);
          setProductId((cur) => initialProductId || cur || rows[0]?.id || "");
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load products."));
      });
    return () => {
      active = false;
    };
  }, [initialProductId]);

  useEffect(() => {
    if (initialProductId) {
      setProductId(initialProductId);
    }
  }, [initialProductId]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    setLoadedId("");
    setError(null);
    setNotice(null);
    fetch(
      `/api/platform/catalog/products/${encodeURIComponent(productId)}/document-requirements`,
      { cache: "no-store" }
    )
      .then(readData<readonly Requirement[]>)
      .then((rows) => {
        if (active) {
          setItems(
            rows.map((row) => ({
              ...row,
              adultRequirement:
                row.adultRequirement ?? (row.isRequired ? "REQUIRED" : "NOT_REQUIRED"),
              childRequirement:
                row.childRequirement ?? (row.isRequired ? "REQUIRED" : "NOT_REQUIRED"),
              infantRequirement:
                row.infantRequirement ?? (row.isRequired ? "REQUIRED" : "NOT_REQUIRED"),
              allowedMimeTypes: [...row.allowedMimeTypes],
            }))
          );
          setLoadedId(productId);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            requestErrorMessage(cause, "Unable to load document requirements.")
          );
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const editable = loadedId === productId;

  function change(index: number, update: Partial<Requirement>) {
    setItems((current) =>
      current.map((item, at) => (at === index ? { ...item, ...update } : item))
    );
    setNotice(null);
    onDirtyChange?.(true);
  }

  function removeRule(index: number) {
    setItems((current) => current.filter((_, at) => at !== index));
    setNotice(null);
    onDirtyChange?.(true);
  }

  async function save(): Promise<boolean> {
    if (!editable) return true;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await readData<readonly Requirement[]>(
        await fetch(
          `/api/platform/catalog/products/${encodeURIComponent(productId)}/document-requirements`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(
              items
                .filter((item) => item.isActive)
                .map((item) => ({
                  code: item.code.trim().toUpperCase(),
                  title: item.title.trim(),
                  scope: item.scope,
                  isRequired: item.isRequired,
                  adultRequirement: item.adultRequirement,
                  childRequirement: item.childRequirement,
                  infantRequirement: item.infantRequirement,
                  allowMultiple: item.allowMultiple,
                  allowedMimeTypes: item.allowedMimeTypes,
                  maxSizeBytes: item.maxSizeBytes,
                  visibility: item.visibility,
                  isActive: item.isActive,
                  sortOrder: item.sortOrder,
                }))
            ),
          }
        )
      );
      setItems(saved.map((item) => ({ ...item, allowedMimeTypes: [...item.allowedMimeTypes] })));
      const successMsg =
        "Document requirements saved. Confirmed bookings use these requirements. Missing files trigger a warning 12 hours before the tour time slot and may cause cancellation when the tour time slot starts unless waived.";
      setNotice(successMsg);
      toast.success(translateUi(successMsg));
      onDirtyChange?.(false);
      await completeSavedCallback(() => onSaved?.());
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to save document requirements.");
      toast.error(translateUi(msg));
      return false;
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <div className="space-y-4">
      {!hideProductSelect && (
        <Card className="shadow-xs">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <FileCheck className="size-4 text-primary" />
              <T source="Product document requirements" />
            </CardTitle>
            <CardDescription className="text-xs">
              <T source="Choose documents to collect after booking." />
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-2 space-y-3">
            <label className="grid max-w-xl gap-1 text-xs font-semibold">
              <T source="Product" />
              <Select
                className={selectClass}
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
              >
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

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 p-3 rounded-xl"
        >
          <AlertCircle className="size-4 shrink-0" />
          <p>{translateUi(String(error ?? ""))}</p>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-xl"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <p>{translateUi(String(notice ?? ""))}</p>
        </div>
      )}

      {loadedId !== productId ? (
        <TabLoadingSkeleton
          type="general"
          title={translateUi("Document requirements")}
          description={translateUi("Loading traveler document types, verification scopes, and validation rules…")}
        />
      ) : (
        <form
          id="product-document-requirements-form"
          ref={(node) => {
            if (node) {
              (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () => save();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-4"
        >
          {/* Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <FileText className="size-4 text-primary" />
                <T source="Document rules" />
                <Badge variant="outline" className="text-xs font-medium ml-1">
                  {items.filter((item) => item.isActive).length}
                </Badge>
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                <T source="Specify required traveler identification, permits, or registration documents." />
              </p>
            </div>

            <div className="flex items-center gap-2">
              {items.some((item) => !item.isActive) && (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showInactive}
                    onChange={(event) => setShowInactive(event.target.checked)}
                    className="rounded border-input text-primary focus:ring-primary size-3.5"
                  />
                  <T source="Show inactive" /> ({items.filter((item) => !item.isActive).length})
                </label>
              )}
              <Button permission="tours.edit"
                type="button"
                variant="outline"
                size="sm"
                disabled={!editable || busy || items.filter((item) => item.isActive).length >= 30}
                onClick={() => {
                  setItems((current) => [
                    ...current,
                    {
                      code: "",
                      title: "",
                      scope: "BOOKING",
                      isRequired: true,
                      adultRequirement: "REQUIRED",
                      childRequirement: "OPTIONAL",
                      infantRequirement: "NOT_REQUIRED",
                      allowMultiple: true,
                      allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png"],
                      maxSizeBytes: 5 * 1048576,
                      visibility: "PARTNER_AND_PLATFORM",
                      isActive: true,
                      sortOrder: current.length,
                    },
                  ]);
                  onDirtyChange?.(true);
                }}
                className="text-xs h-8 font-semibold gap-1.5"
              >
                <Plus className="size-3.5" />
                <T source="Add document rule" />
              </Button>
            </div>
          </div>

          {/* Empty State */}
          {!items.some((item) => item.isActive) && !showInactive && (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center space-y-2">
              <div className="size-10 rounded-xl bg-muted grid place-items-center mx-auto text-muted-foreground">
                <FileText className="size-5" />
              </div>
              <p className="text-xs font-semibold text-foreground">
                <T source="No document rules configured." />
              </p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                <T source="Add document requirements if travelers must upload passports, vouchers, or permits." />
              </p>
            </div>
          )}

          {/* Rules Cards */}
          <div className="space-y-3.5">
            {items.map(
              (item, index) =>
                (item.isActive || showInactive) && (
                  <div
                    key={index}
                    className={`rounded-xl border transition shadow-2xs p-4 space-y-3.5 ${
                      item.isActive
                        ? "border-border bg-card"
                        : "border-border/60 bg-muted/20 opacity-75"
                    }`}
                  >
                    {/* Top Rule Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge
                          variant={item.isActive ? "default" : "outline"}
                          className="font-mono text-xs uppercase px-2 py-0.5 tracking-wide"
                        >
                          {item.code.trim() || translateUi("NEW_RULE")}
                        </Badge>
                        <span className="text-xs font-bold text-foreground truncate">
                          {(item.localizedTitle ?? item.title).trim() || translateUi("Untitled document")}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={!editable || busy}
                          onClick={() => change(index, { isActive: !item.isActive })}
                          className={`text-xs h-7 px-2 font-medium ${
                            item.isActive
                              ? "text-muted-foreground hover:text-foreground"
                              : "text-emerald-600 hover:text-emerald-700 font-semibold"
                          }`}
                        >
                          {item.isActive ? (
                            <T source="Deactivate" />
                          ) : (
                            <T source="Activate" />
                          )}
                        </Button>
                        <Button permission="tours.edit"
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={!editable || busy}
                          onClick={() => removeRule(index)}
                          className="text-destructive hover:bg-destructive/10 text-xs h-7 px-1.5"
                          title={translateUi("Remove rule")}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Main Rule Fields */}
                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="flex items-center gap-1 text-foreground">
                          <T source="Code" />
                        </span>
                        <Input
                          value={item.code}
                          onChange={(event) =>
                            change(index, { code: event.target.value.toUpperCase() })
                          }
                          placeholder={translateUi("PASSPORT")}
                          maxLength={64}
                          disabled={!editable || busy}
                          className="h-9 text-xs font-mono uppercase"
                        />
                      </label>

                      <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                        <span className="text-foreground">
                          <T source="Title" />
                        </span>
                        <Input
                          value={item.title}
                          onChange={(event) => change(index, { title: event.target.value })}
                          placeholder={translateUi("Passport photo")}
                          maxLength={160}
                          disabled={!editable || busy}
                          className="h-9 text-xs"
                        />
                      </label>

                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="flex items-center gap-1 text-foreground">
                          <Layers className="size-3 text-muted-foreground" />
                          <T source="Scope" />
                        </span>
                        <Select
                          className={selectClass}
                          value={item.scope}
                          onChange={(event) =>
                            change(index, {
                              scope: event.target.value as Requirement["scope"],
                            })
                          }
                          disabled={!editable || busy}
                        >
                          <option value="BOOKING">{translateUi("Booking")}</option>
                          <option value="PASSENGER">{translateUi("Each passenger")}</option>
                        </Select>
                      </label>

                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="flex items-center gap-1 text-foreground">
                          <Shield className="size-3 text-muted-foreground" />
                          <T source="Visibility" />
                        </span>
                        <Select
                          className={selectClass}
                          value={item.visibility}
                          onChange={(event) =>
                            change(index, {
                              visibility: event.target.value as Requirement["visibility"],
                            })
                          }
                          disabled={!editable || busy}
                        >
                          <option value="PARTNER_AND_PLATFORM">
                            {translateUi("Partner and Platform")}
                          </option>
                          <option value="PLATFORM_ONLY">{translateUi("Platform only")}</option>
                        </Select>
                      </label>

                      <label className="grid gap-1 text-xs font-semibold">
                        <span className="text-foreground">
                          <T source="Maximum file size (MB)" />
                        </span>
                        <NumericDraftInput
                          min={0.1}
                          max={20}
                          step={0.1}
                          value={item.maxSizeBytes}
                          formatValue={(value) => String(Number((value / 1048576).toFixed(2)))}
                          toCanonical={(value) => Math.round(value * 1048576)}
                          onValueChange={(value) => change(index, { maxSizeBytes: value })}
                          disabled={!editable || busy}
                          className="h-9 text-xs"
                        />
                      </label>
                    </div>

                    {/* Scope-specific Requirements: Passenger Matrix vs Booking Level */}
                    {item.scope === "PASSENGER" ? (
                      <div className="rounded-xl border border-border/80 bg-muted/30 p-3 space-y-2.5">
                        <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <Layers className="size-3.5 text-primary" />
                          <T source="Passenger Document Requirements Matrix" />
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <label className="grid gap-1 text-xs">
                            <span className="font-semibold text-foreground">
                              <T source="Adult" />
                            </span>
                            <Select
                              className={selectClass}
                              value={item.adultRequirement}
                              disabled={!editable || busy}
                              onChange={(event) => {
                                const val = event.target.value as RequirementLevel;
                                change(index, {
                                  adultRequirement: val,
                                  isRequired:
                                    val === "REQUIRED" ||
                                    item.childRequirement === "REQUIRED" ||
                                    item.infantRequirement === "REQUIRED",
                                });
                              }}
                            >
                              <option value="REQUIRED">{translateUi("Required")}</option>
                              <option value="OPTIONAL">{translateUi("Optional")}</option>
                              <option value="NOT_REQUIRED">{translateUi("Not required")}</option>
                            </Select>
                          </label>

                          <label className="grid gap-1 text-xs">
                            <span className="font-semibold text-foreground">
                              <T source="Child" />
                            </span>
                            <Select
                              className={selectClass}
                              value={item.childRequirement}
                              disabled={!editable || busy}
                              onChange={(event) => {
                                const val = event.target.value as RequirementLevel;
                                change(index, {
                                  childRequirement: val,
                                  isRequired:
                                    item.adultRequirement === "REQUIRED" ||
                                    val === "REQUIRED" ||
                                    item.infantRequirement === "REQUIRED",
                                });
                              }}
                            >
                              <option value="REQUIRED">{translateUi("Required")}</option>
                              <option value="OPTIONAL">{translateUi("Optional")}</option>
                              <option value="NOT_REQUIRED">{translateUi("Not required")}</option>
                            </Select>
                          </label>

                          <label className="grid gap-1 text-xs">
                            <span className="font-semibold text-foreground">
                              <T source="Infant" />
                            </span>
                            <Select
                              className={selectClass}
                              value={item.infantRequirement}
                              disabled={!editable || busy}
                              onChange={(event) => {
                                const val = event.target.value as RequirementLevel;
                                change(index, {
                                  infantRequirement: val,
                                  isRequired:
                                    item.adultRequirement === "REQUIRED" ||
                                    item.childRequirement === "REQUIRED" ||
                                    val === "REQUIRED",
                                });
                              }}
                            >
                              <option value="REQUIRED">{translateUi("Required")}</option>
                              <option value="OPTIONAL">{translateUi("Optional")}</option>
                              <option value="NOT_REQUIRED">{translateUi("Not required")}</option>
                            </Select>
                          </label>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 p-2.5 rounded-lg border border-border/80 bg-muted/20 text-xs">
                        <input
                          type="checkbox"
                          id={`booking-req-${index}`}
                          checked={item.isRequired}
                          onChange={(event) => change(index, { isRequired: event.target.checked })}
                          disabled={!editable || busy}
                          className="rounded border-input text-primary focus:ring-primary size-4"
                        />
                        <label
                          htmlFor={`booking-req-${index}`}
                          className="font-medium text-foreground cursor-pointer select-none"
                        >
                          <T source="Mandatory document to submit booking" />
                        </label>
                      </div>
                    )}

                    {/* File Types & Settings */}
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
                      {/* Allowed MIME Types Toggle Chips */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground mr-1">
                          <T source="Allowed formats:" />
                        </span>
                        {mimeTypes.map((mime) => {
                          const isSelected = item.allowedMimeTypes.includes(mime);
                          return (
                            <button
                              key={mime}
                              type="button"
                              disabled={!editable || busy}
                              onClick={() =>
                                change(index, {
                                  allowedMimeTypes: isSelected
                                    ? item.allowedMimeTypes.filter((value) => value !== mime)
                                    : [...item.allowedMimeTypes, mime],
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                                isSelected
                                  ? "fp-selected-control shadow-2xs"
                                  : "bg-muted text-muted-foreground hover:bg-muted/80"
                              }`}
                            >
                              {isSelected && <Check className="size-3" />}
                              {mimeLabels[mime]}
                            </button>
                          );
                        })}
                      </div>

                      {/* Multiple Files Checkbox */}
                      <label className="flex items-center gap-1.5 cursor-pointer select-none font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={item.allowMultiple}
                          onChange={(event) => change(index, { allowMultiple: event.target.checked })}
                          disabled={!editable || busy}
                          className="rounded border-input text-primary focus:ring-primary size-3.5"
                        />
                        <T source="Allow multiple files" />
                      </label>
                    </div>
                  </div>
                )
            )}
          </div>

          {/* Action Bar */}
          {!embedded && (
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button permission="tours.edit"
                type="submit"
                disabled={!editable || busy}
                className="text-xs h-9 font-semibold gap-1.5"
              >
                {busy ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                {busy ? <T source="Saving…" /> : <T source="Save document rules" />}
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
