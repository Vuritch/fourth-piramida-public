"use client";
import { refreshAfterSave, savedRefreshMessage } from "@/lib/saved-refresh";
import { displayDate } from "@/lib/date-display";

import { RequiredLabel } from "@/components/ui/required-label";
import { CancellationFinancialStrip } from "./cancellation-financial-strip";
import { Can } from "@/components/access-provider";
import { ExtraServiceSelection, validateBookingOptionGroups, type ExtraServiceChoice, type ExtraServiceQuoteLine, type ExtraPassengerQuantities } from "./extra-service-selection";
import { Select } from "@/components/ui/select";
import { useConfirm } from "@/components/confirmation-provider";
import { NumericDraftInput } from "@/components/ui/numeric-draft-input";
import { requestErrorMessage, ApiRequestError, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { useEffect, useMemo, useState } from "react";
import { uiDateTimeFormat, currentUiLocale, uiDisplayNames  } from "@/lib/locale-format";
import { remapTravelerLabels } from "@/lib/booking-traveler-positions";
import { T, useT } from "@/components/localization-provider";
import { WhatsAppInput } from "@/components/whatsapp-input";
import { BookingTagsPicker } from "@/components/booking-tags-picker";
import { BookingActivityPanel } from "@/components/booking-activity-panel";
import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DollarSign,
  DoorClosed,
  FileText,
  History,
  Info,
  Languages,
  LoaderCircle,
  Minus,
  PencilLine,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  User,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { toast } from "@/components/ui/toast";
import {
  reportFormError,
  type FieldErrorRule,
} from "@/lib/form-error-feedback";
import { validateRoomNumber } from "@/lib/room-validation";
import { validBookingQuote } from "@/lib/booking-quote-validation";
import { usePartnerBookingDates } from "@/lib/use-partner-booking-dates";

const amendmentFieldRules: readonly FieldErrorRule[] = [
  { pattern: /room/i, selector: "#amendment-room" },
  { pattern: /hotel|pickup/i, selector: "#amendment-hotel" },
  { pattern: /reason|decision/i, selector: "#amendment-reason" },
  { pattern: /price|rate|override/i, selector: "#amendment-price" },
  { pattern: /tour|product/i, selector: "#amendment-tour" },
  { pattern: /date/i, selector: "#amendment-date" },
  { pattern: /departure|time/i, selector: "#amendment-departure" },
  { pattern: /lead|guest|name/i, selector: "#amendment-lead-name" },
  { pattern: /whatsapp|phone/i, selector: "#amendment-lead-phone" },
  { pattern: /hotel/i, selector: "#amendment-hotel" },
  { pattern: /room/i, selector: "#amendment-room" },
  { pattern: /collection|amount/i, selector: "#amendment-collection-amount" },
];

type Fields = {
  productId: string;
  serviceDate: string;
  departureLocalTime: string | null;
  guestLanguageCode: string;
  adultCount: number;
  childCount: number;
  infantCount: number;
  leadGuestName: string;
  leadGuestPhone: string;
  leadGuestEmail: string | null;
  requestedCapacityUnits: number | null;
  promotionCode: string | null;
  pickupHotelName: string | null;
  roomNumber: string | null;
  notes: string | null;
  partnerReference: string | null;
  customerCollectionMode: "PARTNER" | "FOURTH_PIRAMIDA";
  customerCurrencyCode: string;
  expectedFpCollectionAmount: string | null;
  selectedOptionChoiceIds: string[];
  selectedOptionQuantities: Record<string, number>;
  selectedOptionPassengerQuantities: ExtraPassengerQuantities | null;
  passengers: { ordinal: number; ageYears?: number; name?: string | null }[];
  tagIds: string[];
  customTags: string[];
};

type ExceptionCaseItem = {
  id: string;
  kind: string;
  status: string;
  requestNote: string;
  proposedAmount: string;
  finalAmount?: string | null;
  currencyCode: string;
  decisionReason?: string | null;
  requestedAt?: string;
  decidedAt?: string;
  affectedAdultCount?: number;
  affectedChildCount?: number;
  affectedInfantCount?: number;
  affectedEntitlementAmount?: string | null;
  automatic?: boolean;
};

type Detail = Fields & {
  partnerCompanyId?: string;
  consumedOptionChoiceIds?: string[];
  consumedExtraServices?: ExtraServiceChoice[];
  id: string;
  version: number;
  approvalStatus: string;
  completionStatus: string;
  exceptionStatus: string;
  serviceStartsAt: string | null;
  editClosesAt?: string | null;
  canEditBeforeConfirmation?: boolean;
  hasConfirmedCommitment?: boolean;
  hasPendingAmendment?: boolean;
  settlementCurrencyCode?: string | null;
  commercialSnapshot?: { settlementAmount: string; settlementCurrencyCode: string } | null;
  exceptionCase?: ExceptionCaseItem | null;
};

type Request = {
  id: string;
  bookingVersion?: number;
  status: string;
  proposedFields: Partial<Fields>;
  proposedQuote: Preview["quote"];
  requestedByName: string;
  requestedAt: string;
  requestReason: string;
  decisionReason: string | null;
};

type Metadata = {
  capacityMode?: string;
  serviceMode?: string;
  defaultDeparture?: string;
  departures: string[];
  languages: string[];
  guideLanguageMode: string;
  assignments: { languageCode: string; departureLocalTime: string }[];
  bands: { code: string }[];
  groups: { id: string; label: string; selectionMode: string; choices: ExtraServiceChoice[] }[];
};

type Preview = {
  quote: { lines: ExtraServiceQuoteLine[]; settlementAmount: string; settlementCurrencyCode: string } | null;
  currentAmount: string;
  previewToken: string;
};

function checkedPreview(value: Preview): Preview {
  if (!value || typeof value.currentAmount !== "string" || !/^\d+\.\d{2}$/.test(value.currentAmount) ||
    typeof value.previewToken !== "string" || !/^[a-f0-9]{64}$/.test(value.previewToken) ||
    (value.quote !== null && !validBookingQuote(value.quote, false))) throw new Error("The amendment quote response is invalid. Retry pricing.");
  return value;
}

const labels: Record<string, string> = {
  productId: "Tour",
  serviceDate: "Service date",
  departureLocalTime: "Tour Time Slot",
  guestLanguageCode: "Guest language",
  adultCount: "Adults",
  childCount: "Children",
  infantCount: "Infants",
  leadGuestName: "Leader name",
  leadGuestPhone: "WhatsApp number",
  leadGuestEmail: "Email address",
  requestedCapacityUnits: "Capacity units",
  promotionCode: "Promotion code",
  pickupHotelName: "Hotel name",
  roomNumber: "Room number",
  notes: "Booking notes",
  partnerReference: "Partner reference",
  customerCollectionMode: "Customer collected by",
  customerCurrencyCode: "Collection currency",
  expectedFpCollectionAmount: "Requested FP collection",
  selectedOptionChoiceIds: "Options / Add-ons",
  selectedOptionQuantities: "Extra-service quantities",
  selectedOptionPassengerQuantities: "Extra-service participants",
  passengers: "Child ages",
  tagIds: "Booking tags",
  customTags: "Custom tags",
};

const data = readApiData;
const normalize = (value: Detail) => ({ ...value, selectedOptionQuantities: value.selectedOptionQuantities ?? {}, selectedOptionPassengerQuantities: value.selectedOptionPassengerQuantities ?? null, serviceDate: value.serviceDate.slice(0, 10) });

export function BookingAmendmentPanel({
  mode,
  bookingId,
  onChanged,
  onOpenCancellation,
  onDirtyChange,
  onBusyChange,
  onClose,
}: Readonly<{
  mode: "partner" | "platform";
  bookingId: string;
  onChanged?: () => void;
  onOpenCancellation?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  onClose?: () => void;
}>) {
  const t = useT();
  const confirm = useConfirm();
  const base = `/api/${mode}/bookings/submitted/${encodeURIComponent(bookingId)}`;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [form, setForm] = useState<Detail | null>(null);
  const bookingDates = usePartnerBookingDates(`/api/${mode}/bookings`, form?.productId ?? "", mode === "platform" ? detail?.partnerCompanyId ?? "" : "", form?.serviceDate ?? "", mode === "partner" || !!detail?.partnerCompanyId);
  const [savedForm, setSavedForm] = useState<Detail | null>(null);
  const [savedReason, setSavedReason] = useState("");
  const [conflict, setConflict] = useState(false);
  const [requests, setRequests] = useState<Request[]>([]);
  const [pendingCancellation, setPendingCancellation] = useState<ExceptionCaseItem | null>(null);
  const [exceptionHistory, setExceptionHistory] = useState<ExceptionCaseItem[]>([]);
  const [metadata, setMetadata] = useState<Metadata | null>(null);
  const [metadataLoading, setMetadataLoading] = useState(false);
  const [metadataError, setMetadataError] = useState("");
  const [metadataRetry, setMetadataRetry] = useState(0);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [priceMode, setPriceMode] = useState("KEEP");
  const [price, setPrice] = useState("");
  const [priceReason, setPriceReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [previewState, setPreviewState] = useState<{
    key: string; result: Preview | null; error: string; pending: boolean;
  } | null>(null);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const [roomError, setRoomError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"edit" | "history">("edit");

  function proposedValue(key: string, value: unknown): string {
    if (value === null || value === undefined || value === "") return t("Not provided");
    if (key === "serviceDate" && typeof value === "string") return displayDate(value);
    if (key === "productId") return t(products.find((product) => product.id === value)?.name ?? "Tour unavailable");
    if (key === "guestLanguageCode") return uiDisplayNames([currentUiLocale()], { type: "language" }).of(String(value)) ?? String(value);
    if (key === "selectedOptionChoiceIds" && Array.isArray(value)) {
      return value.map((id) => t(metadata?.groups.flatMap((group) => group.choices).find((choice) => choice.id === id)?.label ?? "Configured option")).join(", ") || t("None");
    }
    if (key === "selectedOptionQuantities" && typeof value === "object" && !Array.isArray(value)) {
      return Object.entries(value).filter(([, quantity]) => typeof quantity === "number" && quantity > 0)
        .map(([id, quantity]) => `${quantity} × ${t(metadata?.groups.flatMap(group => group.choices).find(choice => choice.id === id)?.label ?? "Configured option")}`).join(", ") || t("None");
    }
    if (key === "selectedOptionPassengerQuantities" && value && typeof value === "object" && !Array.isArray(value)) return Object.entries(value).map(([id, counts]) => {
      const q = counts as { adultCount: number; childCount: number; infantCount: number };
      const label = metadata?.groups.flatMap(group => group.choices).find(choice => choice.id === id)?.label ?? "Configured option";
      return `${t(label)}: ${q.adultCount} ${t("Adults")} · ${q.childCount} ${t("Children")} · ${q.infantCount} ${t("Infants")}`;
    }).join(", ") || t("None");
    if (key === "tagIds" && Array.isArray(value)) return t("{count} reusable tags selected", { count: value.length });
    if (key === "passengers" && Array.isArray(value)) return value.map((item) => String(item.ageYears ?? "")).filter(Boolean).join(", ") || t("None");
    return Array.isArray(value) ? value.join(", ") : String(value);
  }

  function acceptLoaded(booking: Detail, rows: Request[], cases: ExceptionCaseItem[], preserveDraft = false) {
    if (!booking || booking.id !== bookingId || !Number.isInteger(booking.version) || !Array.isArray(rows) || !rows.every(row => row && typeof row.id === "string" && row.id.length > 0 && typeof row.status === "string" && row.proposedFields && typeof row.proposedFields === "object" && !Array.isArray(row.proposedFields)) || !Array.isArray(cases))
      throw new Error("The booking response is invalid. Reload the latest details.");
    const pending = mode === "partner" ? rows.find(row => row.status === "PENDING") : undefined;
    if (mode === "partner" && booking.hasPendingAmendment && !pending) throw new Error("This request changed while loading. Reload the latest details.");
    if (pending?.bookingVersion !== undefined && pending.bookingVersion !== booking.version) throw new Error("This request changed while loading. Reload the latest details.");
    const next = normalize({ ...booking, ...(pending?.proposedFields ?? {}) });
    const edits = preserveDraft && form && savedForm ? Object.fromEntries(Object.keys(labels).filter(key => JSON.stringify(form[key as keyof Fields]) !== JSON.stringify(savedForm[key as keyof Fields])).map(key => [key, form[key as keyof Fields]])) : {};
    const nextReason = pending?.requestReason ?? "";
    setDetail(normalize(booking)); setForm({ ...next, ...edits }); setSavedForm(next); setSavedReason(nextReason);
    if (!preserveDraft || reason === savedReason) setReason(nextReason);
    setRequests(rows); setExceptionHistory(cases);
    setPendingCancellation(cases.find(c => c.status === "PENDING") ?? (booking.exceptionCase?.status === "PENDING" ? booking.exceptionCase : null));
    setConflict(false);
  }
  async function load(preserveDraft = false) {
    const [booking, rows, cases] = await Promise.all([
      fetch(base, { cache: "no-store" }).then(data<Detail>),
      fetch(`${base}/amendments`, { cache: "no-store" }).then(data<Request[]>),
      fetch(`${base}/exception-history`, { cache: "no-store" })
        .then(data<ExceptionCaseItem[]>),
    ]);
    acceptLoaded(booking, rows, cases, preserveDraft);
    setMetadataRetry(value => value + 1);
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch(base, { cache: "no-store" }).then(data<Detail>),
      fetch(`${base}/amendments`, { cache: "no-store" }).then(data<Request[]>),
      fetch(`${base}/exception-history`, { cache: "no-store" })
        .then(data<ExceptionCaseItem[]>),
    ])
      .then(([booking, rows, cases]) => {
        if (active) {
          acceptLoaded(booking, rows, cases);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load booking changes."));
      });
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [base]);

  useEffect(() => {
    if (!form?.productId || !form.serviceDate) {
      setMetadataLoading(false);
      return;
    }
    const controller = new AbortController();
    setMetadata(null);
    setMetadataLoading(true);
    setMetadataError("");
    void fetch(`${base}/amendment-options?${new URLSearchParams({ productId: form.productId, serviceDate: form.serviceDate })}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(data<Metadata>)
      .then((value) => {
        if (!value || !Array.isArray(value.departures) || !Array.isArray(value.languages) || !Array.isArray(value.assignments) ||
          !Array.isArray(value.bands) || !Array.isArray(value.groups) ||
          !validateBookingOptionGroups(value.groups.map(group => ({ ...group, isRequired: false })))) {
          throw new Error("The extra-service response is invalid. Retry loading.");
        }
        if (!controller.signal.aborted) {
          setMetadata(value);
          if (value.serviceMode === "DATE_ONLY") setForm(prior => prior && prior.productId !== detail?.productId && prior.departureLocalTime !== null ? { ...prior, departureLocalTime: null } : prior);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setMetadataError(requestErrorMessage(cause, "Unable to load tour options."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setMetadataLoading(false);
      });
    return () => controller.abort();
  }, [base, form?.productId, form?.serviceDate, metadataRetry]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const url =
        mode === "partner"
          ? `/api/partner/catalog/lookup?search=${encodeURIComponent(search)}&locale=${currentUiLocale()}`
          : `/api/platform/catalog/products/lookup?search=${encodeURIComponent(search)}&status=PUBLISHED`;
      void fetch(url, { signal: controller.signal })
        .then(data<{ id: string; name: string }[]>)
        .then(setProducts)
        .catch(() => {
          if (!controller.signal.aborted) setError("Tours could not be loaded.");
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, search]);

  function update<K extends keyof Fields>(key: K, value: Fields[K]) {
    setForm((prior) => (prior ? { ...prior, [key]: value } : prior));
    if (key === "roomNumber" && typeof value === "string") {
      setRoomError(validateRoomNumber(value, false));
    }
  }

  function updateCount(key: "adultCount" | "childCount" | "infantCount", value: number) {
    const safeValue = Math.max(key === "adultCount" ? 1 : 0, Math.min(10000, value));
    setForm((prior) => {
      if (!prior) return prior;
      const next = { ...prior, [key]: safeValue };
      return { ...next, passengers: remapTravelerLabels(prior.passengers, prior, next) };
    });
  }

  const pendingChanges = useMemo((): Partial<Fields> => {
    if (!detail || !form) return {};
    const changed: Record<string, unknown> = {};
    for (const key of Object.keys(labels) as (keyof Fields)[]) {
      const ages = (items: Fields["passengers"]) =>
        items
          .filter((item) => item.ageYears !== undefined || item.name !== undefined)
          .map(({ ordinal, ageYears, name }) => ({ ordinal, ...(ageYears !== undefined ? { ageYears } : {}), ...(name !== undefined ? { name: name || null } : {}) }))
          .sort((a, b) => a.ordinal - b.ordinal);
      const value = key === "passengers" ? ages(form.passengers) : form[key];
      const old = key === "passengers" ? ages(detail.passengers) : detail[key];
      if (JSON.stringify(value) !== JSON.stringify(old)) changed[key] = value;
    }
    if (mode === "platform" && priceMode !== "KEEP") {
      changed["priceAdjustment"] = priceMode === "REMOVE" ? null : { kind: "FULL_OVERRIDE", value: price, reason: priceReason };
    }
    return changed as Partial<Fields>;
  }, [detail, form, mode, priceMode, price, priceReason]);
  const changedJson = JSON.stringify(pendingChanges);
  const pendingRequest = requests.find(row => row.status === "PENDING");
  const editingWaiting = mode === "partner" && Boolean(detail?.canEditBeforeConfirmation);
  const previewUrl = `${base}/${editingWaiting ? "edit" : "amendments"}/preview`;
  const dirty = Boolean(form && savedForm && (Object.keys(labels).some(key => JSON.stringify(form[key as keyof Fields]) !== JSON.stringify(savedForm[key as keyof Fields])) || reason !== savedReason || priceMode !== "KEEP"));
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  const previewKey = JSON.stringify([previewUrl, pendingRequest?.id, detail?.version, changedJson, previewRetry]);
  const hasChanges = Object.keys(pendingChanges).length > 0;
  const currentPreviewState = previewState?.key === previewKey ? previewState : null;
  const preview = currentPreviewState?.result ?? null;
  const previewError = currentPreviewState?.error ?? "";
  const previewLoading = hasChanges && (!currentPreviewState || currentPreviewState.pending);

  // Auto-preview changes whenever form modifications occur
  useEffect(() => {
    if (!detail || !hasChanges) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setPreviewState({ key: previewKey, result: null, error: "", pending: true });
      const currentChanged = JSON.parse(changedJson);
      void fetch(previewUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: detail.version,
          fields: currentChanged,
        }),
        signal: controller.signal,
      })
        .then(data<Preview>)
        .then(checkedPreview)
        .then((result) => {
          if (!controller.signal.aborted) {
            setPreviewState({ key: previewKey, result, error: "", pending: false });
          }
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) {
            setPreviewState({ key: previewKey, result: null,
              error: requestErrorMessage(cause, "Unable to review the extra-service amendment quote."), pending: false });
          }
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [previewUrl, detail?.version, changedJson, previewKey, hasChanges]);

  async function submit(action: "preview" | "apply") {
    if (!detail) return;
    if ((form?.productId !== detail.productId || form?.serviceDate !== detail.serviceDate) && !bookingDates.selectedDay?.bookable) { setError(t("This partner is not allowed to book this date, or the date is unavailable.")); return; }
    if (!form?.pickupHotelName?.trim()) { setError(t("Hotel name is required.")); return; }
    const currentChanged = pendingChanges;
    const currentChangedKeys = Object.keys(currentChanged);
    if (currentChangedKeys.length === 0) return;

    const simpleFields = new Set([
      "pickupHotelName",
      "roomNumber",
      "leadGuestName",
      "leadGuestPhone",
      "leadGuestEmail",
      "partnerReference",
      "notes",
      "tagIds",
      "customTags",
      "passengers",
    ]);
    const isSimpleOnly = currentChangedKeys.length > 0 && currentChangedKeys.every((key) => simpleFields.has(key)) && (mode !== "platform" || priceMode === "KEEP");

    if (currentChanged.roomNumber) {
      const roomErr = validateRoomNumber(currentChanged.roomNumber);
      if (roomErr) {
        reportFormError({
          error: roomErr,
          translate: t,
          title: t("Invalid Room Number"),
          targetSelector: "#amendment-room",
          fieldRules: amendmentFieldRules,
        });
        return;
      }
    }

    if (action === "apply") {
      if (!isSimpleOnly && !editingWaiting && reason.trim().length < 10) {
        reportFormError({
          error: "Please explain the booking change (minimum 10 characters).",
          translate: t,
          title: t("Reason required"),
          targetSelector: "#amendment-reason",
          fieldRules: amendmentFieldRules,
        });
        return;
      }
    }

    setBusy(true);
    setError("");
    try {
      let activePreview = preview;
      if (action === "apply" && !activePreview && (mode === "partner" || !isSimpleOnly || editingWaiting || pendingRequest)) {
        try {
          activePreview = await fetch(previewUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              version: detail.version,
              fields: currentChanged,
            }),
          }).then(data<Preview>).then(checkedPreview);
          setPreviewState({ key: previewKey, result: activePreview, error: "", pending: false });
        } catch (cause) {
          throw cause instanceof Error ? cause : new Error("Unable to review the extra-service amendment quote.");
        }
      }

      const writeUrl = editingWaiting ? `${base}/edit/save` : mode === "partner" && pendingRequest ? `${base}/amendments/${encodeURIComponent(pendingRequest.id)}/revise` : `${base}/amendments/apply`;
      const result = await fetch(action === "preview" ? previewUrl : writeUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: detail.version,
          fields: currentChanged,
          ...(action === "apply" ? { reason, previewToken: activePreview?.previewToken } : {}),
        }),
      }).then(data<Preview & { id?: string; version?: number; approvalStatus?: string }>);
      if (action === "apply" && (!result || typeof result.id !== "string" || !result.id || editingWaiting && (!Number.isInteger(result.version) || result.version !== detail.version + 1 || result.approvalStatus !== "RESUBMITTED")))
        throw new Error("The save response is invalid. Your edits are retained; reload the latest details before trying again.");

      if (action === "preview") setPreviewState({ key: previewKey, result: checkedPreview(result), error: "", pending: false });
      else {
        const refreshed = await refreshAfterSave(async () => { await load(); await onChanged?.(); });
        if (!refreshed) { setConflict(true); setError(savedRefreshMessage); }
        setPreviewState(null);
        setPriceMode("KEEP");
        setPrice("");
        setPriceReason("");
        const msg = editingWaiting ? t("Booking updated and awaiting Admin review.") : mode === "partner" && pendingRequest ? t("Requested changes updated. Your confirmed booking stays unchanged until Admin approves.") : mode === "partner" && !isSimpleOnly ? t("Change request sent to Admin. Your confirmed booking stays unchanged until approval.") : mode === "partner" ? t("Change request sent to Admin. Your confirmed booking stays unchanged until approval.") : t("Booking changes saved and partner notified.");
        toast.success(msg, { title: t("Changes Saved") });
        if (refreshed) {
          onDirtyChange?.(false);
          onClose?.();
        }
      }
    } catch (cause) {
      reportFormError({
        error: cause,
        translate: t,
        title: t("Changes failed"),
        fieldRules: amendmentFieldRules,
        fallbackMessage: "Unable to save booking changes.",
      });
      setError(requestErrorMessage(cause, "Unable to save booking changes."));
      if (cause instanceof ApiRequestError && cause.status === 409 && /changed.*editing|updated or decided|confirmed booking changed|changed concurrently|preview changed|booking changed|request changed|no longer pending/i.test(cause.message)) {
        setConflict(true); setError("This booking or request changed. Your unsaved changes are retained. Reload the latest details and review before saving again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function withdrawRequest() {
    if (!detail || !pendingRequest || busy || conflict) return;
    if (!await confirm({ title: t("Withdraw requested changes?"), message: "Only this pending amendment will be withdrawn. Your confirmed booking, seats and agreed price stay unchanged.", confirmLabel: t("Withdraw requested changes") })) return;
    setBusy(true); setError("");
    try {
      const result = await fetch(`${base}/amendments/${encodeURIComponent(pendingRequest.id)}/withdraw`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: detail.version }) }).then(data<{ id: string; status: string }>);
      if (!result || result.id !== pendingRequest.id || result.status !== "INVALIDATED") throw new Error("The save response is invalid. Your edits are retained; reload the latest details before trying again.");
      const refreshed = await refreshAfterSave(async () => { await load(); await onChanged?.(); });
      if (!refreshed) { setConflict(true); setError(savedRefreshMessage); }
      setPreviewState(null); toast.success(t("Requested changes withdrawn. Your confirmed booking is unchanged."));
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to save booking changes."));
      if (cause instanceof ApiRequestError && cause.status === 409) setConflict(true);
    } finally { setBusy(false); }
  }

  async function decide(id: string, approve: boolean) {
    if (reason.trim().length < 10) {
      reportFormError({
        error: "Please provide a decision reason of at least 10 characters.",
        translate: t,
        title: t("Reason required"),
        targetSelector: "#amendment-decision-reason",
        fieldRules: amendmentFieldRules,
      });
      return;
    }
    setBusy(true);
    setError("");
    try {
      await fetch(`${base}/amendments/${id}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approve, reason }),
      }).then(data<unknown>);
      const refreshed = await refreshAfterSave(async () => { await load(); await onChanged?.(); });
      if (!refreshed) { setConflict(true); setError(savedRefreshMessage); }
      setReason("");
      toast.success(t("Booking change decision recorded and partner notified."), { title: t("Decision Recorded") });
      if (refreshed) {
        onDirtyChange?.(false);
        onClose?.();
      }
    } catch (cause) {
      reportFormError({
        error: cause,
        translate: t,
        title: t("Decision failed"),
        fieldRules: amendmentFieldRules,
        fallbackMessage: "Unable to review booking changes.",
      });
    } finally {
      setBusy(false);
    }
  }

  function quickDate(daysAhead: number) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: bookingDates.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const part = (type: string) => parts.find(value => value.type === type)?.value;
    const target = new Date(`${part("year")}-${part("month")}-${part("day")}T12:00:00Z`);
    target.setUTCDate(target.getUTCDate() + daysAhead);
    return target.toISOString().slice(0, 10);
  }
  function setQuickDate(daysAhead: number) {
    const dateStr = quickDate(daysAhead);
    if (!bookingDates.allowed(dateStr)) return;
    update("serviceDate", dateStr);
  }

  const hasPendingAmendment = requests.some((r) => r.status === "PENDING");
  const isCancelled = detail?.exceptionStatus === "CANCELLED" || detail?.approvalStatus === "CANCELLED";
  const isNoShow = detail?.exceptionStatus === "NO_SHOW";
  const departureCutoffTime = (detail?.serviceStartsAt || detail?.editClosesAt)
    ? new Date((detail.serviceStartsAt || detail.editClosesAt)!).getTime()
    : null;
  const isDeparturePassed = Boolean(
    !isCancelled &&
    !isNoShow &&
    !pendingCancellation &&
    !editingWaiting &&
    departureCutoffTime &&
    departureCutoffTime <= clock,
  );
  const active =
    detail &&
    (detail?.approvalStatus === "CONFIRMED" || editingWaiting) &&
    detail.completionStatus !== "COMPLETED" &&
    detail.exceptionStatus === "NONE" &&
    !isCancelled && !isNoShow &&
    !pendingCancellation &&
    !(mode === "platform" && hasPendingAmendment) &&
    !isDeparturePassed;

  const changed = pendingChanges;
  const changedKeys = Object.keys(changed);
  const simpleFields = new Set([
    "pickupHotelName",
    "roomNumber",
    "leadGuestName",
    "leadGuestPhone",
    "leadGuestEmail",
    "partnerReference",
    "notes",
    "tagIds",
    "customTags",
    "passengers",
  ]);
  const isSimpleOnly = changedKeys.length > 0 && changedKeys.every((key) => simpleFields.has(key)) && (mode !== "platform" || priceMode === "KEEP");

  const cancellationCase =
    exceptionHistory.find(
      (c) =>
        c.kind === "CANCELLATION" &&
        ["APPROVED", "APPLIED", "WAIVED", "OVERRIDDEN"].includes(c.status)
    ) ??
    (detail?.exceptionCase?.kind === "CANCELLATION"
      ? detail.exceptionCase
      : null) ??
    exceptionHistory.find((c) => c.kind === "CANCELLATION") ??
    null;

  const noShowCase =
    exceptionHistory.find(
      (c) =>
        c.kind === "NO_SHOW" &&
        ["APPROVED", "APPLIED", "WAIVED", "OVERRIDDEN"].includes(c.status)
    ) ??
    (detail?.exceptionCase?.kind === "NO_SHOW" ? detail.exceptionCase : null) ??
    exceptionHistory.find((c) => c.kind === "NO_SHOW") ??
    null;

  const activeCase = cancellationCase ?? (isNoShow ? noShowCase : null);
  const currency =
    activeCase?.currencyCode ??
    detail?.commercialSnapshot?.settlementCurrencyCode ??
    "USD";
  const affectedEntitlement =
    activeCase?.affectedEntitlementAmount != null
      ? Number(activeCase.affectedEntitlementAmount)
      : Number(detail?.commercialSnapshot?.settlementAmount ?? 0);
  const proposedFee =
    activeCase?.proposedAmount != null ? Number(activeCase.proposedAmount) : 0;
  const finalFee =
    activeCase?.finalAmount != null ? Number(activeCase.finalAmount) : null;
  const effectiveFee = finalFee ?? proposedFee;
  const estimatedRefund = Math.max(0, affectedEntitlement - effectiveFee);
  const passengerTotal =
    (detail?.adultCount ?? 0) + (detail?.childCount ?? 0) + (detail?.infantCount ?? 0);
  const affectedGuestsTotal =
    (activeCase?.affectedAdultCount ?? 0) +
    (activeCase?.affectedChildCount ?? 0) +
    (activeCase?.affectedInfantCount ?? 0);
  const isEntireParty =
    !activeCase || affectedGuestsTotal === 0 || affectedGuestsTotal >= passengerTotal;

  function formatMoney(amount: number, curr: string) {
    return `${amount.toFixed(2)} ${curr}`;
  }

  return (
    <div className="space-y-5 text-sm" data-unsaved={dirty ? "true" : undefined}>
      {busy && (
        <div
          role="status"
          aria-live="polite"
          className="sticky top-0 z-30 flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card/95 backdrop-blur-md px-4 py-3 shadow-lg transition-all animate-in fade-in slide-in-from-top-2"
        >
          <div className="flex items-center gap-3">
            <div className="size-8 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
              <LoaderCircle className="size-4 animate-spin text-primary" />
            </div>
            <div>
              <p className="font-semibold text-xs text-foreground">
                <T source="Saving booking changes…" />
              </p>
              <p className="text-[11px] text-muted-foreground">
                <T source="Validating corrections and updating reservation…" />
              </p>
            </div>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-primary px-2.5 py-1 rounded-full bg-primary/10 border border-primary/20">
            <T source="In progress" />
          </span>
        </div>
      )}
      {!detail && !error && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-primary/20 bg-primary/[0.03] p-4 text-muted-foreground animate-pulse shadow-2xs">
          <LoaderCircle className="size-5 animate-spin text-primary shrink-0" />
          <div>
            <p className="font-semibold text-xs text-foreground"><T source="Loading booking details…" /></p>
            <p className="text-[11px] text-muted-foreground"><T source="Retrieving reservation details, amendment requests and history…" /></p>
          </div>
        </div>
      )}
      {conflict && <div role="alert" className="space-y-3 rounded-2xl border border-amber-400/50 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"><p>{t(error)}</p><Button type="button" disabled={busy} variant="outline" onClick={async () => { setBusy(true); try { await load(true); setPreviewState(null); setError(""); onChanged?.(); } catch (cause) { setError(requestErrorMessage(cause, "Unable to load booking changes.")); } finally { setBusy(false); } }}><T source="Reload latest details and keep my edits" /></Button></div>}
      {/* Tab Navigation Switcher: Edit Booking Details vs Booking Change History */}
      {detail && (
        <nav
          aria-label={t("Booking Amendment Sections")}
          className="flex items-center gap-1.5 p-1 rounded-2xl border border-border/70 bg-card shadow-2xs overflow-x-auto"
        >
          <Can permission="bookings.edit"><button
            type="button"
            onClick={() => setActiveTab("edit")}
            className={cn(
              "flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
              activeTab === "edit"
                ? "fp-selected-control dark:bg-white shadow-xs"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            {isDeparturePassed ? (
              <FileText className="size-3.5" />
            ) : (
              <PencilLine className="size-3.5" />
            )}
            <span>
              {isDeparturePassed ? (
                <T source="Booking Details (Tour Time Slot Passed)" />
              ) : (
                <T source="Edit Booking Details" />
              )}
            </span>
            {changedKeys.length > 0 && (
              <span
                className="flex size-2 rounded-full bg-amber-500 animate-pulse"
                title={t("Unsaved modifications")}
              />
            )}
          </button></Can>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={cn(
              "flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
              activeTab === "history"
                ? "fp-selected-control dark:bg-white shadow-xs"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            <History className="size-3.5" />
            <span><T source="Booking Change History" /></span>
            {requests.length > 0 && (
              <span
                className={cn(
                  "text-[10px] px-1.5 py-0.2 rounded-full font-bold",
                  activeTab === "history"
                    ? "bg-white/20 text-white dark:bg-[#0b1329]/20 dark:text-[#0b1329]"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {requests.length}
              </span>
            )}
          </button>
        </nav>
      )}

      {/* 1. AUDITED CORRECTIONS NOTICE & CUTOFF HEADER (CLEAN & MODERN) */}
      {detail && activeTab === "edit" && !isCancelled && !isNoShow && !pendingCancellation && !isDeparturePassed && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.03] px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-6 sm:size-7 rounded-lg sm:rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
              <Info className="size-3 sm:size-3.5" />
            </div>
            <p className="text-muted-foreground text-[11px] sm:text-xs leading-snug">
              {t(
                editingWaiting
                  ? "Save corrections to your submitted booking. Admin will review the latest details; opening this editor does not release your held seats."
                  : mode === "partner" && hasPendingAmendment
                  ? "You can update this pending request. Confirmed details, prices and seats stay unchanged until Admin approves the latest request."
                  : mode === "partner"
                  ? "Changes require Admin approval. Your approved details and seats stay effective until approval. All edits stop when the tour time slot starts."
                  : "Edit booking details until tour time slot. Partners are notified of every change."
              )}
            </p>
          </div>

          {detail?.serviceStartsAt && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background/80 border border-border/60 text-[11px] font-medium text-muted-foreground shrink-0">
              <Clock className="size-3 text-primary" />
              <span><T source="Edits close when the tour time slot starts" /></span>
            </span>
          )}
        </div>
      )}

      {/* CANCELLED BOOKING MODERN NOTICE & SUMMARY */}
      {isCancelled && (
        <div
          role="region"
          aria-label={t("Booking Cancelled Notice")}
          className="rounded-2xl border border-rose-500/30 bg-gradient-to-b from-rose-500/[0.08] via-rose-500/[0.03] to-background p-4 sm:p-5 space-y-4 shadow-2xs motion-safe:animate-in motion-safe:fade-in-0"
        >
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rose-500/15 pb-3.5">
            <div className="flex items-start gap-3 min-w-0">
              <div className="size-10 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 grid place-items-center shrink-0 mt-0.5 shadow-2xs">
                <XCircle className="size-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-sm sm:text-base tracking-tight text-foreground">
                    <T source="Reservation Cancelled & Closed" />
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 uppercase tracking-wider">
                    <CheckCircle2 className="size-3" />
                    <T source="Cancelled & Confirmed" />
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <T source="This reservation was cancelled and confirmed by platform administration. Operational corrections, schedule changes, and passenger edits are permanently closed." />
                </p>
              </div>
            </div>

            {onOpenCancellation && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenCancellation}
                className="text-xs h-8.5 gap-1.5 rounded-xl border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer font-semibold shadow-2xs shrink-0 self-start sm:self-auto"
              >
                <RotateCcw className="size-3.5" />
                <span><T source="View Cancellation & Financial Details" /></span>
              </Button>
            )}
          </div>

          {/* Cancellation Info Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {/* Reason */}
            <div className="rounded-xl border border-border/80 bg-background/90 p-3 space-y-1">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                <T source="Cancellation Reason" />
              </span>
              <p className="font-medium text-foreground text-xs leading-relaxed break-words">
                {cancellationCase?.requestNote || t("Partner requested booking cancellation.")}
              </p>
              {cancellationCase?.requestedAt && (
                <span className="text-[10px] text-muted-foreground block pt-0.5">
                  <T
                    source="Requested on {date}"
                    values={{ date: uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(cancellationCase.requestedAt)) }}
                  />
                </span>
              )}
            </div>

            {/* Travelers Affected */}
            <div className="rounded-xl border border-border/80 bg-background/90 p-3 space-y-1">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                <T source="Travelers Affected" />
              </span>
              <p className="font-bold text-foreground text-xs">
                {isEntireParty ? (
                  <T source="Entire party ({count} guests)" values={{ count: passengerTotal }} />
                ) : (
                  <span>
                    {cancellationCase?.affectedAdultCount ? (
                      <T source="{count} Adults" values={{ count: cancellationCase.affectedAdultCount }} />
                    ) : null}
                    {cancellationCase?.affectedChildCount ? (
                      <span> · <T source="{count} Children" values={{ count: cancellationCase.affectedChildCount }} /></span>
                    ) : null}
                    {cancellationCase?.affectedInfantCount ? (
                      <span> · <T source="{count} Infants" values={{ count: cancellationCase.affectedInfantCount }} /></span>
                    ) : null}
                  </span>
                )}
              </p>
              <span className="text-[10px] text-muted-foreground block">
                {isEntireParty
                  ? <T source="All passenger spots cancelled and capacity released" />
                  : <T source="Partial party cancellation" />}
              </span>
            </div>

            {/* Admin Decision Note (if present) */}
            {cancellationCase?.decisionReason && (
              <div className="sm:col-span-2 rounded-xl border border-rose-500/20 bg-background/90 p-3 space-y-1">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Admin Decision Note" />
                </span>
                <p className="font-medium text-foreground text-xs leading-relaxed break-words">
                  {cancellationCase.decisionReason}
                </p>
                {cancellationCase.decidedAt && (
                  <span className="text-[10px] text-muted-foreground block pt-0.5">
                    <T
                      source="Decided on {date}"
                      values={{ date: uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(cancellationCase.decidedAt)) }}
                    />
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Financial Settlement Equation: Tour Value − Fee = Refund */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
              <T source="Financial Settlement Breakdown" />
            </span>
            <CancellationFinancialStrip
              tourAmount={affectedEntitlement}
              feeAmount={effectiveFee}
              refundAmount={estimatedRefund}
              currency={currency}
              policyFee={proposedFee}
              feeCustomInfo={finalFee != null && Math.abs(finalFee - proposedFee) > 0.01 ? `${formatMoney(effectiveFee, currency)} (${t("Custom")})` : null}
            />
          </div>
        </div>
      )}

      {/* NO SHOW RECORDED NOTICE */}
      {isNoShow && !isCancelled && (
        <div
          role="region"
          aria-label={t("Cancellation notice")}
          className="rounded-2xl border border-purple-500/30 bg-purple-500/[0.05] p-4 sm:p-5 space-y-3 shadow-2xs"
        >
          <div className="flex items-start gap-3">
            <div className="size-10 rounded-2xl bg-purple-500/15 text-purple-600 dark:text-purple-400 grid place-items-center shrink-0 mt-0.5">
              <AlertCircle className="size-5" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-sm sm:text-base tracking-tight text-foreground">
                <T source="Reservation cancelled" />
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T source="This booking was marked as a traveler cancellation. Operational corrections and amendments are closed." />
              </p>
            </div>
          </div>
          {onOpenCancellation && (
            <div className="pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenCancellation}
                className="text-xs h-8 gap-1.5 rounded-xl border-purple-500/30 text-purple-700 dark:text-purple-300 hover:bg-purple-500/10 cursor-pointer font-semibold"
              >
                <RotateCcw className="size-3.5" />
                <span><T source="View cancellation and fee details" /></span>
              </Button>
            </div>
          )}
        </div>
      )}


      {/* ERROR BANNER */}
      {error && !conflict && (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/25 bg-destructive/10 p-3.5 text-xs text-destructive font-medium flex items-center justify-between gap-2 shadow-2xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="size-4 shrink-0" />
            <p className="leading-relaxed break-words">{t(error)}</p>
          </div>
          <button
            type="button"
            onClick={() => setError("")}
            className="rounded p-1 hover:bg-destructive/20 text-destructive/80 hover:text-destructive transition-colors shrink-0"
            aria-label={t("Dismiss error")}
          >
            <X className="size-4" />
          </button>
          {!detail && <Button type="button" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await load(); setError(""); } catch (cause) { setError(requestErrorMessage(cause, "Unable to load booking changes.")); } finally { setBusy(false); } }}><T source="Reload booking details" /></Button>}
        </div>
      )}

      {/* PENDING CANCELLATION LOCK BANNER */}
      {pendingCancellation && !isCancelled && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3 shadow-2xs motion-safe:animate-in motion-safe:fade-in-0"
        >
          <div className="flex items-start gap-3">
            <div className="size-9 rounded-xl bg-amber-500/20 text-amber-800 dark:text-amber-200 grid place-items-center shrink-0 mt-0.5">
              <AlertCircle className="size-5" />
            </div>
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-bold text-sm text-foreground">
                  <T source="Operational Corrections Locked" />
                </h4>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-500/30">
                  <T source="Cancellation Request Pending" />
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T
                  source="This booking has an open cancellation request awaiting admin review: &ldquo;{note}&rdquo;. Editing details is locked to prevent financial and capacity conflicts."
                  values={{ note: pendingCancellation.requestNote || t("Traveler plans changed") }}
                />
              </p>
              <div className="rounded-xl border border-border/80 bg-background/80 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span><T source="Request Note:" /></span>
                  <span className="font-medium text-foreground">{pendingCancellation.requestNote}</span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span><T source="Estimated policy fee:" /></span>
                  <span className="font-semibold text-foreground">
                    {pendingCancellation.proposedAmount} {pendingCancellation.currencyCode}
                  </span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                {t(
                  mode === "partner"
                    ? "If the travelers changed their mind and wish to continue with the tour, you can withdraw the cancellation request in 'Cancellation' to re-enable editing."
                    : "To edit this booking, withdraw or resolve the pending cancellation request in 'Cancellation'."
                )}
              </p>
              {onOpenCancellation && (
                <div className="pt-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenCancellation}
                    className="text-xs font-semibold gap-1.5 rounded-xl border-amber-500/40 hover:bg-amber-500/15"
                  >
                    <span><T source="Open Cancellation & Exceptions" /></span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PENDING AMENDMENT LOCK BANNER */}
      {hasPendingAmendment && mode === "partner" && !isCancelled && !pendingCancellation && (
        <div
          role="alert"
          className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 space-y-3 shadow-2xs motion-safe:animate-in motion-safe:fade-in-0"
        >
          <div className="flex items-start gap-3">
            <div className="size-9 rounded-xl bg-sky-500/20 text-sky-800 dark:text-sky-200 grid place-items-center shrink-0 mt-0.5">
              <Clock className="size-5" />
            </div>
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-bold text-sm text-foreground">
                  <T source="Edit requested changes" />
                </h4>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-900 dark:text-sky-200 border border-sky-500/30">
                  <T source="Change Request Under Review" />
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T source="The form contains your latest requested changes. Saving updates the request and notifies Admin; your confirmed booking stays unchanged until approval." />
              </p>
            </div>
          </div>
        </div>
      )}
      {/* 2. DEPARTURE CLOSED: MODERN, CLEAN & INFORMATIVE STATE */}
      {isDeparturePassed && activeTab === "edit" && (
        <div
          role="region"
          aria-label={t("Tour Time Slot cutoff reached")}
          className="space-y-4 motion-safe:animate-in motion-safe:fade-in-0"
        >
          {/* Hero Status Banner */}
          <div className="rounded-2xl border border-amber-500/25 bg-gradient-to-br from-amber-500/[0.08] via-amber-500/[0.03] to-background p-4 sm:p-5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="size-10 rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 grid place-items-center shrink-0 mt-0.5 shadow-2xs">
                  <Clock className="size-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-sm sm:text-base tracking-tight text-foreground">
                      <T source="Operational corrections close when the Tour Time Slot starts" />
                    </h3>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30 uppercase tracking-wider">
                      <CheckCircle2 className="size-3" />
                      <T source="Tour Departed" />
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
                    {detail?.serviceStartsAt ? (
                      <T
                        source="The scheduled tour time slot for this tour ({time}) has passed. Live operational modifications are disabled after the tour time slot starts to protect dispatch and logistics."
                        values={{
                          time: uiDateTimeFormat(currentUiLocale(), {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(detail.serviceStartsAt)),
                        }}
                      />
                    ) : (
                      <T source="The scheduled tour time slot for this tour has passed. Live operational modifications are disabled after the tour time slot starts." />
                    )}
                  </p>
                </div>
              </div>

              {/* Quick switch to change history */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("history")}
                className="h-8.5 gap-1.5 rounded-xl border-amber-500/30 text-amber-800 dark:text-amber-200 hover:bg-amber-500/10 text-xs font-semibold shrink-0 cursor-pointer"
              >
                <History className="size-3.5" />
                <span><T source="View change history" /></span>
                {requests.length > 0 && (
                  <span className="ms-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-bold">
                    {requests.length}
                  </span>
                )}
              </Button>
            </div>
          </div>

          {/* Confirmed Booking Summary (Read-Only Snapshot) */}
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <div className="size-7 rounded-lg bg-primary/10 text-primary grid place-items-center">
                  <FileText className="size-3.5" />
                </div>
                <h4 className="font-bold text-sm tracking-tight text-foreground">
                  <T source="Confirmed Reservation Snapshot" />
                </h4>
              </div>
              <span className="text-xs text-muted-foreground font-mono">
                {detail?.partnerReference ?? ""}
              </span>
            </div>

            {/* Grid details */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {/* Tour Name & Schedule */}
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Tour Experience" />
                </span>
                <p className="font-semibold text-foreground text-xs leading-snug">
                  {products.find((p) => p.id === detail?.productId)?.name ?? t("Tour experience")}
                </p>
                <div className="flex items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                  <Calendar className="size-3 text-primary shrink-0" />
                  <span>{detail?.serviceDate}</span>
                  {detail?.departureLocalTime && (
                    <>
                      <span>•</span>
                      <Clock className="size-3 text-primary shrink-0" />
                      <span>{detail.departureLocalTime}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Lead Traveler */}
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Lead Traveler" />
                </span>
                <p className="font-semibold text-foreground text-xs">
                  {detail?.leadGuestName || "—"}
                </p>
                <div className="text-[11px] text-muted-foreground space-y-0.5 pt-0.5">
                  {detail?.leadGuestPhone && <p className="truncate">{detail.leadGuestPhone}</p>}
                  {detail?.leadGuestEmail && <p className="truncate">{detail.leadGuestEmail}</p>}
                </div>
              </div>

              {/* Party Size & Language */}
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Passengers & Language" />
                </span>
                <div className="flex items-center gap-2 font-semibold text-foreground text-xs">
                  <Users className="size-3.5 text-primary shrink-0" />
                  <span>
                    <T source="{count} Adults" values={{ count: detail?.adultCount ?? 0 }} />
                    {Boolean(detail?.childCount) && (
                      <> · <T source="{count} Children" values={{ count: detail?.childCount ?? 0 }} /></>
                    )}
                    {Boolean(detail?.infantCount) && (
                      <> · <T source="{count} Infants" values={{ count: detail?.infantCount ?? 0 }} /></>
                    )}
                  </span>
                </div>
                {detail?.guestLanguageCode && (
                  <p className="text-[11px] text-muted-foreground uppercase pt-0.5">
                    {t("Guide Language: {code}", { code: detail.guestLanguageCode.toUpperCase() })}
                  </p>
                )}
              </div>

              {/* Pickup Hotel & Room */}
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1 sm:col-span-2 lg:col-span-2">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Pickup Location & Room" />
                </span>
                <p className="font-semibold text-foreground text-xs">
                  {detail?.pickupHotelName || t("No hotel pickup specified")}
                </p>
                {detail?.roomNumber && (
                  <p className="text-[11px] text-muted-foreground">
                    {t("Room: {room}", { room: detail.roomNumber })}
                  </p>
                )}
              </div>

              {/* Reference / Notes */}
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1 sm:col-span-2 lg:col-span-1">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Agency Reference" />
                </span>
                <p className="font-semibold text-foreground text-xs font-mono">
                  {detail?.partnerReference || "—"}
                </p>
              </div>
            </div>

            {detail?.notes && (
              <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-1">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">
                  <T source="Special Requests / Notes" />
                </span>
                <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                  {detail.notes}
                </p>
              </div>
            )}
          </div>

          {/* Footer Help & Close Action */}
          <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <p className="text-muted-foreground leading-relaxed">
              <T source="Need assistance with a completed or departed tour? Contact platform operations for special post-service adjustments." />
            </p>
            <div className="flex items-center justify-end gap-2 shrink-0">
              {onClose && (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={onClose}
                  className="fp-primary-action h-8.5 px-4 text-xs font-semibold rounded-xl hover:bg-[#0b1329]/90 dark:bg-white dark:hover:bg-white/90 shadow-xs cursor-pointer"
                >
                  <T source="Close" />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. MAIN CORRECTIONS FORM (IF BOOKING IS ACTIVE) */}
      {active && form && activeTab === "edit" && (
        <div data-testid="booking-correction-form" className="space-y-4">
          {/* CARD 1: TOUR & SCHEDULE */}
          <div className="rounded-2xl border border-border bg-card p-4.5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2 border-b border-border/60 pb-2.5">
              <div className="size-7 rounded-lg bg-primary/10 text-primary grid place-items-center">
                <Calendar className="size-3.5" />
              </div>
              <h4 className="font-bold text-sm tracking-tight text-foreground">
                <T source="Tour Experience & Date Schedule" />
              </h4>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {/* Tour Product Search & Select */}
              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="amendment-tour">
                    <Sparkles className="size-3 text-primary" />
                    <span><T source="Tour Product" /></span>
                  </label>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    {mode !== "partner" && <T source="Type below to filter catalogue" />}
                  </span>
                </div>
                <div className={mode === "partner" ? "grid gap-2" : "grid gap-2 sm:grid-cols-[220px_1fr]"}>
                  {mode !== "partner" && <div className="relative">
                    <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <SearchInput
                      value={search}
                      onValueChange={setSearch}
                      placeholder={t("Filter tours…")}
                      disabled={busy}
                      className="h-10 ps-8 text-xs rounded-xl border-border/80 bg-background"
                    />
                  </div>}
                  <Select
                    id="amendment-tour"
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                    aria-label={t("Tour")}
                    value={form.productId}
                    disabled={busy || mode === "partner"}

                    onChange={(event) => {
                      update("productId", event.target.value);
                      update("selectedOptionChoiceIds", []); update("selectedOptionQuantities", {}); update("selectedOptionPassengerQuantities", {});
                    }}
                  >
                    {!products.some((item) => item.id === form.productId) && (
                      <option value={form.productId}>{t("Current tour")}</option>
                    )}
                    {products.map((item) => (
                      <option key={item.id} value={item.id}>
                        {t(item.name)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Service Date with Today / Tomorrow Quick Chips */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="amendment-date">
                    <Calendar className="size-3 text-muted-foreground" />
                    <span><T source="Service Date" /></span>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busy || !bookingDates.allowed(quickDate(0))}
                      onClick={() => setQuickDate(0)}
                      className="rounded-lg px-2 py-0.5 bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground text-[10px] font-semibold border border-border/50 transition cursor-pointer"
                    >
                      <T source="Today" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || !bookingDates.allowed(quickDate(1))}
                      onClick={() => setQuickDate(1)}
                      className="rounded-lg px-2 py-0.5 bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground text-[10px] font-semibold border border-border/50 transition cursor-pointer"
                    >
                      <T source="Tomorrow" />
                    </button>
                  </div>
                </div>
                <Input
                  id="amendment-date"
                  type="date"
                  value={form.serviceDate}
                  isDateAllowed={bookingDates.allowed}
                  dateUnavailableReason={date => t(bookingDates.reason(date))}
                  dateAvailabilityLoading={bookingDates.loading}
                  onCalendarMonthChange={bookingDates.onMonthChange}
                  disabled={busy}
                  onChange={(event) => update("serviceDate", event.target.value)}
                  className="h-10 text-xs rounded-xl border-border/80 bg-background"
                />
                {bookingDates.error && <div role="alert" className="text-xs text-destructive"><p>{t(bookingDates.error)}</p><Button type="button" variant="outline" onClick={bookingDates.retry}>{t("Retry available dates")}</Button></div>}
              </div>

              {/* Tour Time Slot */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="amendment-departure">
                    <Clock className="size-3 text-muted-foreground" />
                    <span><T source="Tour Time Slot" /></span>
                  </label>
                  {metadataLoading && (
                    <span className="text-[10px] font-medium text-primary flex items-center gap-1">
                      <LoaderCircle className="size-2.5 animate-spin" />
                      <T source="Loading…" />
                    </span>
                  )}
                </div>
                {metadataLoading ? (
                  <div className="flex h-10 w-full items-center gap-2 rounded-xl border border-primary/20 bg-primary/[0.03] px-3 text-xs text-primary font-medium animate-pulse">
                    <LoaderCircle className="size-3.5 animate-spin text-primary" />
                    <span><T source="Loading available tour time slots…" /></span>
                  </div>
                ) : (
                  <Select
                    id="amendment-departure"
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                    value={form.departureLocalTime ?? ""}
                    disabled={busy || !metadata || metadata.serviceMode === "DATE_ONLY"}
                    onChange={(event) => update("departureLocalTime", event.target.value || null)}
                  >
                    <option value="">{metadata?.serviceMode === "DATE_ONLY" && metadata.defaultDeparture ? t("Default tour time slot ({time})", { time: metadata.defaultDeparture }) : t(metadata?.serviceMode === "SCHEDULED" ? "Choose tour time slot" : "Default tour time slot")}</option>
                    {form.departureLocalTime && !metadata?.departures.includes(form.departureLocalTime) && (
                      <option value={form.departureLocalTime}>{form.departureLocalTime}</option>
                    )}
                    {metadata?.departures.map((time) => (
                      <option key={time} value={time}>
                        {time}
                      </option>
                    ))}
                  </Select>
                )}
                {metadataError && (
                  <p className="text-[11px] text-rose-500 font-medium">
                    {t(metadataError)}
                  </p>
                )}
              </div>

              {/* Assigned Guide Language if required */}
              {mode !== "partner" && metadata?.guideLanguageMode === "REQUIRED" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="amendment-language" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Languages className="size-3 text-muted-foreground" />
                    <span><T source="Guest Language" /></span>
                  </label>
                  <Select
                    id="amendment-language"
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                    value={form.guestLanguageCode}
                    disabled={busy}
                    onChange={(event) => update("guestLanguageCode", event.target.value)}
                  >
                    <option value="">{t("Choose an assigned language")}</option>
                    {metadata.languages
                      .filter((code) =>
                        metadata.assignments.some(
                          (item) => item.languageCode === code && item.departureLocalTime === (form.departureLocalTime ?? metadata.defaultDeparture ?? metadata.departures[0])
                        )
                      )
                      .map((code) => (
                        <option key={code} value={code}>
                          {uiDisplayNames([currentUiLocale()], { type: "language" }).of(code) ?? code}
                        </option>
                      ))}
                  </Select>
                </div>
              )}
            </div>
          </div>

          {/* CARD 2: GUESTS & HEADCOUNTS */}
          <div className="rounded-2xl border border-border bg-card p-4.5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2 border-b border-border/60 pb-2.5">
              <div className="size-7 rounded-lg bg-primary/10 text-primary grid place-items-center">
                <Users className="size-3.5" />
              </div>
              <h4 className="font-bold text-sm tracking-tight text-foreground">
                <T source="Guests & Headcounts" />
              </h4>
            </div>

            {/* Stepper Counters */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Adults */}
              <div className="p-3.5 rounded-2xl border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors shadow-2xs flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-foreground"><T source="Adults" /></p>
                  <span className="text-[10px] font-semibold text-muted-foreground bg-muted/80 px-1.5 py-0.5 rounded border border-border/50"><T source="Age 12+" /></span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-8.5 p-0 rounded-xl hover:bg-muted font-bold active:scale-95 transition shadow-2xs"
                    disabled={form.adultCount <= 1 || busy}
                    aria-label={t("Remove adult")}
                    onClick={() => updateCount("adultCount", form.adultCount - 1)}
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span className="w-8 text-center font-bold text-base tabular-nums text-foreground">{form.adultCount}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-8.5 p-0 rounded-xl hover:bg-muted font-bold active:scale-95 transition shadow-2xs"
                    disabled={busy}
                    onClick={() => updateCount("adultCount", form.adultCount + 1)}
                    aria-label={t("Add adult")}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>

              {/* Children */}
              <div className="p-3.5 rounded-2xl border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors shadow-2xs flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-foreground"><T source="Children" /></p>
                  <span className="text-[10px] font-semibold text-muted-foreground bg-muted/80 px-1.5 py-0.5 rounded border border-border/50"><T source="Age 3–11" /></span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-8.5 p-0 rounded-xl hover:bg-muted font-bold active:scale-95 transition shadow-2xs"
                    disabled={form.childCount <= 0 || busy}
                    aria-label={t("Remove child")}
                    onClick={() => updateCount("childCount", form.childCount - 1)}
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span className="w-8 text-center font-bold text-base tabular-nums text-foreground">{form.childCount}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-8.5 p-0 rounded-xl hover:bg-muted font-bold active:scale-95 transition shadow-2xs"
                    disabled={busy}
                    onClick={() => updateCount("childCount", form.childCount + 1)}
                    aria-label={t("Add child")}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>

              {/* Infants */}
              <div className="p-3.5 rounded-2xl border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors shadow-2xs flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-foreground"><T source="Infants" /></p>
                  <span className="text-[10px] font-semibold text-muted-foreground bg-muted/80 px-1.5 py-0.5 rounded border border-border/50"><T source="Age 0–2" /></span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-8.5 p-0 rounded-xl hover:bg-muted font-bold active:scale-95 transition shadow-2xs"
                    disabled={form.infantCount <= 0 || busy}
                    aria-label={t("Remove infant")}
                    onClick={() => updateCount("infantCount", form.infantCount - 1)}
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span className="w-8 text-center font-bold text-base tabular-nums text-foreground">{form.infantCount}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-8.5 p-0 rounded-xl hover:bg-muted font-bold active:scale-95 transition shadow-2xs"
                    disabled={busy}
                    onClick={() => updateCount("infantCount", form.infantCount + 1)}
                    aria-label={t("Add infant")}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Lead Guest, WhatsApp & Email */}
            <div className="grid gap-3 sm:grid-cols-2 pt-1 border-t border-border/60">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="amendment-lead-name">
                  <User className="size-3 text-muted-foreground" />
                  <span><T source="Leader name" /><RequiredLabel /></span>
                </label>
                <Input
                  id="amendment-lead-name" required aria-required="true"
                  value={form.leadGuestName ?? ""}
                  maxLength={200}
                  disabled={busy}
                  placeholder={t("e.g. John Doe")}
                  onChange={(event) => update("leadGuestName", event.target.value)}
                  className="h-10 text-xs rounded-xl border-border/80 bg-background"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground" htmlFor="amendment-lead-phone">
                  <T source="WhatsApp number" /><RequiredLabel />
                </label>
                <WhatsAppInput required id="amendment-lead-phone"
                  value={form.leadGuestPhone ?? ""}
                  disabled={busy}
                  onChange={(value) => update("leadGuestPhone", value)}
                />
              </div>
            </div>
          </div>

          {(metadata?.capacityMode === "VEHICLES" || metadata?.capacityMode === "RESOURCES" || form.promotionCode) && <div className="grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2">
            {(metadata?.capacityMode === "VEHICLES" || metadata?.capacityMode === "RESOURCES") && <label className="grid gap-2 text-xs font-semibold"><T source="Capacity units" /><NumericDraftInput min={1} max={10000} value={form.requestedCapacityUnits ?? 1} disabled={busy} onValueChange={value => update("requestedCapacityUnits", value)} /></label>}
            {form.promotionCode && <label className="grid gap-2 text-xs font-semibold"><T source="Promotion code" /><Input maxLength={50} value={form.promotionCode} disabled={busy} onChange={event => update("promotionCode", event.target.value.trim() || null)} /></label>}
          </div>}
          {/* CARD 3: HOTEL PICKUP & LOGISTICS */}
          <div className="rounded-2xl border border-border bg-card p-4.5 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="size-7 rounded-lg bg-primary/10 text-primary grid place-items-center">
                  <Building2 className="size-3.5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm tracking-tight text-foreground">
                    <T source="Hotel Pickup & Accommodation" />
                  </h4>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-muted-foreground bg-muted/60 border border-border/60 px-2 py-0.5 rounded-lg flex items-center gap-1">
                <Clock className="size-3" />
                <T source="Pre-tour details" />
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="amendment-hotel">
                  <Building2 className="size-3 text-muted-foreground" />
                  <span><T source="Hotel Name" /><RequiredLabel /></span>
                </label>
                <Input
                  id="amendment-hotel" required aria-required="true"
                  value={form.pickupHotelName ?? ""}
                  disabled={busy}
                  maxLength={200}
                  placeholder={t("e.g. Marriott Mena House")}
                  onChange={(event) => update("pickupHotelName", event.target.value || null)}
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between" htmlFor="amendment-room">
                  <span className="flex items-center gap-1.5">
                    <DoorClosed className="size-3 text-muted-foreground" />
                    <span><T source="Room Number" /></span>
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    <T source="Digits required (e.g. 402, 12B)" />
                  </span>
                </label>
                <Input
                  id="amendment-room"
                  value={form.roomNumber ?? ""}
                  disabled={busy}
                  maxLength={50}
                  placeholder={t("e.g. 402, 12B, Suite 301")}
                  onChange={(event) => update("roomNumber", event.target.value || null)}
                  className={`h-10 text-xs rounded-xl ${roomError ? "border-destructive focus-visible:ring-destructive/30" : ""}`}
                />
                {roomError && (
                  <p className="text-[11px] font-medium text-destructive flex items-center gap-1 mt-1">
                    <AlertCircle className="size-3 shrink-0" />
                    <span>{t(roomError)}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* CARD 4: COMMERCIALS & REFERENCE */}
          <div className="rounded-2xl border border-border bg-card p-4.5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2 border-b border-border/60 pb-2.5">
              <div className="size-7 rounded-lg bg-primary/10 text-primary grid place-items-center">
                <DollarSign className="size-3.5" />
              </div>
              <h4 className="font-bold text-sm tracking-tight text-foreground">
                <T source="Commercials, References & Notes" />
              </h4>
            </div>

            <div className={`grid gap-3 ${mode !== "partner" ? "sm:grid-cols-2" : ""}`}>
              {/* Partner Booking Reference (hidden for partner) */}
              {mode !== "partner" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="amendment-ref">
                    <T source="Partner Reference" />
                  </label>
                  <Input
                    id="amendment-ref"
                    value={form.partnerReference ?? ""}
                    disabled={busy}
                    maxLength={100}
                    placeholder={t("e.g. AG-2026-98124")}
                    onChange={(event) => update("partnerReference", event.target.value || null)}
                    className="h-10 text-xs rounded-xl font-mono uppercase"
                  />
                </div>
              )}

              {/* Customer Collection Mode */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  <T source="Customer collected by" />
                </label>
                <Select
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                  value={form.customerCollectionMode}
                  disabled={busy}
                  onChange={(event) => {
                    update("customerCollectionMode", event.target.value as Fields["customerCollectionMode"]);
                    if (event.target.value === "PARTNER") update("expectedFpCollectionAmount", null);
                    else if (!form.customerCurrencyCode) update("customerCurrencyCode", "USD");
                  }}
                >
                  <option value="PARTNER">{t("Partner")}</option>
                  <option value="FOURTH_PIRAMIDA">{t("Fourth Piramida")}</option>
                </Select>
              </div>

              {/* FP Collection Currency & Amount */}
              {form.customerCollectionMode === "FOURTH_PIRAMIDA" && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      <T source="Collection Currency" />
                    </label>
                    <Select
                      className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                      value={form.customerCurrencyCode ?? "USD"}
                      disabled={busy}
                      onChange={(event) => update("customerCurrencyCode", event.target.value)}
                    >
                      {["USD", "EUR", "GBP", "EGP"].map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground" htmlFor="amendment-collection-amount">
                      <T source="Requested FP Collection" />
                    </label>
                    <Input
                      id="amendment-collection-amount"
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.expectedFpCollectionAmount ?? ""}
                      disabled={busy}
                      placeholder="0.00"
                      onChange={(event) => update("expectedFpCollectionAmount", event.target.value || null)}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>
                </>
              )}

            </div>

            {/* Reusable Booking Tags */}
            <div className="pt-2 border-t border-border/60">
              <BookingTagsPicker
                mode={mode}
                notes={form.notes ?? ""}
                notesInputId="amendment-notes"
                onNotesChange={value => update("notes", value || null)}
                ids={form.tagIds ?? []}
                custom={form.customTags ?? []}
                disabled={busy}
                onChange={(tagIds, customTags) => {
                  update("tagIds", tagIds);
                  update("customTags", customTags);
                }}
              />
            </div>

            {/* Configured Tour Option Groups */}
            {metadataError && <div role="alert" className="rounded-xl border border-destructive p-3 space-y-2 text-destructive"><p>{t(metadataError)}</p><Button type="button" variant="outline" onClick={() => setMetadataRetry(v => v + 1)}><T source="Reload extra services" /></Button></div>}
            {metadata?.groups && metadata.groups.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-border/60">
                <h5 className="text-xs font-semibold text-foreground"><T source="Tour Options & Add-ons" /></h5>
                {metadata.groups.filter(group => group.choices.some(choice => !choice.extraPricingUnit)).map((group) => (
                  <fieldset key={group.id} className="rounded-xl border border-border bg-muted/15 p-3 space-y-2">
                    <legend className="text-xs font-bold px-1 text-foreground">{t(group.label)}</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {group.choices.filter(choice => !choice.extraPricingUnit).map((choice) => {
                        const isChecked = form.selectedOptionChoiceIds.includes(choice.id);
                        return (
                          <label key={choice.id} className="flex items-center gap-2 p-2 rounded-lg bg-card border border-border text-xs cursor-pointer hover:bg-muted/30">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={isChecked}
                              onChange={(event) =>
                                update(
                                  "selectedOptionChoiceIds",
                                  event.target.checked
                                    ? [...form.selectedOptionChoiceIds.filter((id) => group.selectionMode !== "SINGLE" || !group.choices.some((item) => item.id === id)), choice.id]
                                    : form.selectedOptionChoiceIds.filter((id) => id !== choice.id)
                                )
                              }
                              className="size-4 rounded accent-primary"
                            />
                            <span className="font-medium text-foreground">{t(choice.label)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
              </div>
            )}

            {metadata && <ExtraServiceSelection choices={[...metadata.groups.flatMap(group => group.choices.filter(choice => Boolean(choice.extraPricingUnit) && !detail.consumedOptionChoiceIds?.includes(choice.id))), ...(detail.consumedExtraServices ?? [])]}
              selectedIds={form.selectedOptionChoiceIds} quantities={form.selectedOptionQuantities} passengerQuantities={form.selectedOptionPassengerQuantities} counts={form} consumedIds={detail.consumedOptionChoiceIds ?? []} disabled={busy}
              lines={preview?.quote?.lines ?? []} onChange={(ids, quantities, participants) => setForm(v => v ? { ...v, selectedOptionChoiceIds: ids, selectedOptionQuantities: quantities, selectedOptionPassengerQuantities: participants } : v)} />}
            {previewError && <div role="alert" className="space-y-2 rounded-xl border border-destructive p-3 text-destructive"><p>{t(previewError)}</p>
              <Button type="button" variant="outline" onClick={() => setPreviewRetry(v => v + 1)}><T source={editingWaiting || mode === "partner" && pendingRequest ? "Retry price preview" : "Retry extra-service amendment quote"} /></Button></div>}
            {/* Admin Price Adjustment */}
            {mode === "platform" && (
              <details className="rounded-xl border border-border p-3.5">
                <summary className="cursor-pointer text-xs font-semibold text-foreground">
                  <T source="Platform Admin: Booking-specific Tour Price Override" />
                </summary>
                <div className="mt-3 grid gap-3">
                  <Select
                    value={priceMode}
                    aria-label={t("Price adjustment")}
                    disabled={busy}
                    className="h-10 rounded-xl text-xs"
                    onChange={(event) => {
                      setPriceMode(event.target.value);
                    }}
                  >
                    <option value="KEEP">{t("Keep the existing price adjustment")}</option>
                    <option value="REMOVE">{t("Use the configured tour price")}</option>
                    <option value="OVERRIDE">{t("Set a custom total tour price")}</option>
                  </Select>
                  {priceMode === "OVERRIDE" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold" htmlFor="amendment-price">
                          <T source="Total tour price USD" />
                        </label>
                        <Input
                          id="amendment-price"
                          type="number"
                          min={0}
                          step="0.01"
                          value={price}
                          disabled={busy}
                          onChange={(event) => {
                            setPrice(event.target.value);
                          }}
                          className="h-10 text-xs rounded-xl"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">
                          <T source="Price adjustment reason" />
                        </label>
                        <Input
                          aria-label={t("Price adjustment reason")}
                          placeholder={t("Reason for price override")}
                          maxLength={1000}
                          value={priceReason}
                          disabled={busy}
                          onChange={(event) => {
                            setPriceReason(event.target.value);
                          }}
                          className="h-10 text-xs rounded-xl"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>

          {/* CARD 5: CHANGE REASON & AUDIT SUBMISSION */}
          <div className="rounded-2xl border border-primary/20 bg-primary/[0.02] p-4.5 space-y-4 shadow-2xs">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground flex items-center justify-between" htmlFor="amendment-reason">
                <span><T source="Change Reason & Operational Justification" /></span>
                {isSimpleOnly || editingWaiting ? (
                  <span className="text-[11px] font-normal text-muted-foreground">
                    <T source={editingWaiting ? "(Optional before first confirmation)" : "(Optional for hotel, room, contact, or tags)"} />
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    <T source="Minimum 10 characters required" />
                  </span>
                )}
              </label>
              <textarea
                id="amendment-reason"
                aria-label={t("Change / decision reason")}
                value={reason}
                maxLength={1000}
                disabled={busy}
                placeholder={isSimpleOnly ? t("Optional for hotel, room, contact, or tags") : t("Explain why this booking is being modified (e.g. Guest requested tour time slot change via WhatsApp)")}
                onChange={(event) => setReason(event.target.value)}
                className="h-20 w-full rounded-xl border border-input bg-background p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {/* Live Detected Modifications & Price Impact */}
            {changedKeys.length > 0 && (
              <div role="status" className="rounded-2xl border border-primary/25 bg-primary/5 p-4 space-y-2.5 shadow-2xs motion-safe:animate-in motion-safe:fade-in-0">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="size-6 rounded-lg bg-primary text-primary-foreground grid place-items-center">
                      <Sparkles className="size-3.5" />
                    </div>
                    <span className="font-bold text-xs text-primary">
                      <T source="Modifications in progress ({count})" values={{ count: changedKeys.length }} />
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => { if (savedForm) setForm({ ...savedForm }); setReason(savedReason); setPriceMode("KEEP"); setPrice(""); setPriceReason(""); }}
                    className="h-7 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="size-3" />
                    <span><T source="Reset all changes" /></span>
                  </Button>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {changedKeys.map((key) => {
                    const oldValue = detail ? proposedValue(key, detail[key as keyof Fields]) : "";
                    const newValue = form ? proposedValue(key, form[key as keyof Fields]) : "";
                    return (
                      <div
                        key={key}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-card border border-border text-xs shadow-2xs"
                      >
                        <span className="font-semibold text-muted-foreground">{labels[key] ? t(labels[key]) : key}:</span>
                        <span className="line-through text-rose-600 dark:text-rose-400 font-medium text-[11px]">{oldValue}</span>
                        <span className="text-muted-foreground opacity-60">→</span>
                        <span className="font-bold text-foreground text-[11px]">{newValue}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Live Price Diff in pill bar if available */}
                {preview && (
                  <div className="flex items-center gap-2 pt-2 border-t border-primary/20 text-xs">
                    <span className="font-semibold text-primary"><T source="Price Impact" />:</span>
                    <span className="line-through text-muted-foreground font-medium">{preview.currentAmount} {detail?.settlementCurrencyCode ?? detail?.commercialSnapshot?.settlementCurrencyCode ?? t("USD")}</span>
                    <span className="text-muted-foreground">→</span>
                    <span className="font-bold text-foreground">
                      {preview.quote?.settlementAmount ?? preview.currentAmount} {preview.quote?.settlementCurrencyCode ?? t("USD")}
                    </span>
                    <span className="text-[10px] font-semibold bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded-md">
                      <T source="Validated" />
                    </span>
                  </div>
                )}
                {previewLoading && (
                  <div className="flex items-center gap-2 pt-2 border-t border-primary/20 text-xs text-muted-foreground">
                    <LoaderCircle className="size-3.5 animate-spin text-primary" />
                    <span><T source="Calculating adjusted B2B pricing..." /></span>
                  </div>
                )}
              </div>
            )}

            {/* Submission Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              {mode === "partner" && pendingRequest && <Button type="button" variant="outline" disabled={busy || conflict} onClick={() => void withdrawRequest()}><T source="Withdraw requested changes" /></Button>}
              <Button permission="bookings.edit"
                type="button"
                aria-label={t(editingWaiting ? "Save changes for Admin review" : mode === "partner" && pendingRequest ? "Update requested changes" : mode === "partner" ? "Send changes for Admin review" : "Save and notify partner")}
                disabled={busy || conflict || !changedKeys.length || (mode === "partner" && pendingRequest && !dirty) || (editingWaiting || Boolean(mode === "partner" && pendingRequest) || changedKeys.some(key => ["productId", "serviceDate", "departureLocalTime", "adultCount", "childCount", "infantCount", "selectedOptionChoiceIds", "selectedOptionQuantities", "selectedOptionPassengerQuantities", "requestedCapacityUnits", "promotionCode"].includes(key))) && (previewLoading || Boolean(previewError) || Boolean(metadataError))}
                onClick={() => void submit("apply")}
                className="fp-primary-action h-10 px-5 text-xs font-semibold gap-1.5 rounded-xl hover:bg-[#0b1329]/90 dark:bg-white dark:hover:bg-white/90 shadow-xs cursor-pointer"
              >
                {busy ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin text-primary-foreground" />
                    <span><T source="Saving changes…" /></span>
                  </>
                ) : (
                  <>
                    <Send className="size-3.5" />
                    <span>{t(editingWaiting ? "Save changes for Admin review" : mode === "partner" && pendingRequest ? "Update requested changes" : mode === "partner" ? "Send changes for Admin review" : "Save and notify partner")}</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Quick jump to Change History footer */}
          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border/70 bg-card hover:bg-muted/50 transition cursor-pointer"
            >
              <History className="size-3.5 text-primary" />
              <span><T source="View full change history & audit trail" /></span>
              {requests.length > 0 && (
                <span className="text-[10px] bg-muted px-1.5 py-0.2 rounded-full font-bold">
                  {requests.length}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* 3. CHANGE HISTORY & AUDIT TAB */}
      {detail && activeTab === "history" && (
        <div className="space-y-5">
          {/* PENDING / RECENT AMENDMENT REQUESTS */}
          {requests.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                <Clock className="size-4 text-primary" />
                <span><T source="Amendment request history" /></span>
              </h4>
              {requests.map((row) => (
                <div key={row.id} className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-foreground">{row.requestedByName}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          row.status === "PENDING"
                            ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20"
                            : row.status === "APPLIED"
                            ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20"
                            : row.status === "INVALIDATED"
                            ? "bg-muted text-muted-foreground border border-border"
                            : "bg-destructive/10 text-destructive border border-destructive/20"
                        }`}
                      >
                        {t(row.status === "INVALIDATED" && row.decisionReason?.startsWith("Replaced by") ? "Replaced by an updated request" : row.status === "INVALIDATED" && row.decisionReason?.startsWith("Partner withdrew") ? "Withdrawn" : row.status === "APPLIED" ? "Approved and applied" : row.status === "PENDING" ? "Awaiting approval" : row.status === "REJECTED" ? "Rejected" : "Closed")}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(row.requestedAt))}
                    </span>
                  </div>

                  {row.requestReason && (
                    <p className="text-xs text-muted-foreground bg-muted/30 p-2.5 rounded-xl border border-border/50">
                      {row.requestReason}
                    </p>
                  )}

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-0.5">
                      <span><T source={row.status === "PENDING" ? "Requested Field Changes (Before vs After)" : "Requested changes as submitted"} /></span>
                    </div>
                    <div className="grid gap-2">
                      {Object.entries(row.proposedFields).map(([key, value]) => {
                        const oldVal = detail ? (detail as unknown as Record<string, unknown>)[key] : undefined;
                        const oldDisplay = proposedValue(key, oldVal);
                        const newDisplay = proposedValue(key, value);
                        return (
                          <div
                            key={key}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-border/70 bg-muted/20 shadow-2xs"
                          >
                            <div className="sm:w-1/3 min-w-0">
                              <span className="font-semibold text-xs text-foreground block truncate">
                                {t(labels[key] ?? key)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 sm:w-2/3 min-w-0 flex-wrap sm:flex-nowrap">
                              {row.status === "PENDING" && <><div className="min-w-0 flex-1 rounded-lg bg-background p-2 border border-border/50">
                                <span className="text-[10px] text-muted-foreground block font-medium uppercase"><T source="Before" /></span>
                                <span className="font-mono text-xs line-through text-muted-foreground block truncate">
                                  {oldDisplay || "—"}
                                </span>
                              </div>
                              <span className="text-amber-600 dark:text-amber-400 font-bold shrink-0 text-sm">→</span></>}
                              <div className="min-w-0 flex-1 rounded-lg bg-emerald-500/10 dark:bg-emerald-950/30 p-2 border border-emerald-500/30">
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block font-bold uppercase"><T source="After (Requested)" /></span>
                                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300 block truncate">
                                  {newDisplay || "—"}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {row.proposedQuote && (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-300"><T source="Requested Partner price" />:</span>
                      <span className="font-bold text-foreground">
                        {row.proposedQuote.settlementAmount} {row.proposedQuote.settlementCurrencyCode}
                      </span>
                    </div>
                  )}

                  {row.decisionReason && (
                    <p className="text-xs text-muted-foreground italic">
                      {row.decisionReason}
                    </p>
                  )}

                  {mode === "platform" && row.status === "PENDING" && !pendingCancellation && !isCancelled && !isNoShow && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                      <Input
                        id="amendment-decision-reason"
                        aria-label={t("Change / decision reason")}
                        value={reason}
                        maxLength={1000}
                        placeholder={t("Decision reason (min 10 characters)")}
                        onChange={(event) => setReason(event.target.value)}
                        className="h-9 text-xs rounded-xl flex-1 min-w-[200px]"
                      />
                      <Button permission="bookings.approve"
                        size="sm"
                        disabled={busy || !active}
                        onClick={() => void decide(row.id, true)}
                        className="h-9 px-3 text-xs font-semibold gap-1 bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer"
                      >
                        {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                        <span><T source="Approve changes" /></span>
                      </Button>
                      <Button permission="bookings.approve"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void decide(row.id, false)}
                        className="h-9 px-3 text-xs font-semibold gap-1 text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
                        <span><T source="Reject changes" /></span>
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* AUDITED BOOKING CHANGE HISTORY TIMELINE */}
          <BookingActivityPanel
            key={detail.version}
            base={`/api/${mode}/bookings/submitted`}
            bookingId={bookingId}
            title={
              isCancelled ? (
                <T source="Prior booking change history" />
              ) : (
                <T source="Booking change history" />
              )
            }
          />
        </div>
      )}
    </div>
  );
}
