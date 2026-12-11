"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { BookingDraftReadOnly } from "@/components/booking-draft-read-only";
import { useCan, Can } from "@/components/access-provider";
import { NegativeWalletWarning } from "@/components/negative-wallet-warning";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { uiDisplayNames } from "@/lib/locale-format";
import { usePartnerBookingDates } from "@/lib/use-partner-booking-dates";
import { useConfirm } from "@/components/confirmation-provider";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { validBookingQuote } from "@/lib/booking-quote-validation";

import { T, useLocalization, useT } from "@/components/localization-provider";
import { ExtraServiceSelection, validateBookingOptionGroups, type ExtraServiceChoice, type ExtraPassengerQuantities } from "./extra-service-selection";
import { BookingTagsPicker } from "@/components/booking-tags-picker";
import { BookingChangeRequestPanel, changeRequestSection } from "@/components/booking-change-request";
import { localizedCode } from "@/components/localized-code";

import { AlertCircle, AlertTriangle, ArrowRight, Baby, Building2, Calendar, Check, CheckCircle2, ChevronDown, Clock, Compass, DoorClosed, DollarSign, FileText, Info, Languages, LoaderCircle, Minus, Phone, Plus, RefreshCw, Save, Search, Send, Smile, Sparkles, Tag, UploadCloud, User, Users, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { BookingDocumentPanel, type DocumentRequirement } from "@/components/booking-document-panel";
import { WhatsAppInput } from "@/components/whatsapp-input";
import { CollectionAmountInput } from "@/components/collection-amount-input";
import { normalizeWhatsAppNumber, validateCollectionAmount, validateWhatsAppNumber } from "@/lib/booking-contact-validation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { NumberTicker } from "@/components/ui/number-ticker";
import { BorderBeam } from "@/components/ui/border-beam";
import { ShinyBadge } from "@/components/ui/shiny-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { validateRoomNumber } from "@/lib/room-validation";
import { EditorDialog, EditorSection } from "@/components/editor-dialog";
import { DialogRoot, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { reportFormError, highlightAndScrollToField, type FieldErrorRule } from "@/lib/form-error-feedback";
import { cn } from "@/lib/utils";

export type Mode = "partner" | "platform";

export type Product = Readonly<{ id: string; name: string; code?: string; status?: string; bookingUnit?: string }>;
const PRODUCT_PAGE_SIZE = 25;
export type Partner = Readonly<{ id: string; legalName: string; displayName: string | null; status: string }>;
export type Currency = Readonly<{ code: string; displayName: string; unitsPerUsd: string }>;

export type OptionGroup = Readonly<{
  id: string;
  code: string;
  label: string;
  isRequired: boolean;
  selectionMode: "SINGLE" | "MULTI";
  choices: readonly Readonly<ExtraServiceChoice & {
    id: string;
    label: string;
    isIncluded: boolean;
    prices: readonly Readonly<{ unit: string; amount: string }>[];
  }>[];
}>;

export type Quote = Readonly<{
  quoteToken?: string;
  lines: readonly Readonly<{
    choiceId?: string; chargeUnit?: string; pricingUnit?: string; amountUsd?: string; totalSettlementAmount?: string; settlementCurrencyCode?: string;
    code: string;
    label: string;
    quantity: number;
    totalUsd: string;
    source: string;
  }>[];
  baseUsdAmount: string;
  addonUsdAmount: string;
  discountUsdAmount: string;
  finalUsdAmount: string;
  settlementCurrencyCode: string;
  settlementAmount: string;
  fx: { unitsPerUsd: string };
  promotion: { code: string } | null;
}>;

export type ScheduleWindow = Readonly<{
  state: "OPEN" | "ON_REQUEST" | "CLOSED";
  serviceMode?: "DATE_ONLY" | "SCHEDULED";
  capacityMode?: "UNLIMITED" | "GUESTS" | "VEHICLES" | "GROUPS" | "RESOURCE";
  capacityState: "AVAILABLE" | "FEW_LEFT" | "FULL" | "ON_REQUEST" | "CLOSED";
  reasons: readonly string[];
  held?: number;
  confirmed?: number;
  remaining?: number | null;
  departures: readonly Readonly<{
    localTime: string;
    state: "OPEN" | "ON_REQUEST";
    capacityState: "AVAILABLE" | "FEW_LEFT" | "FULL" | "ON_REQUEST" | "CLOSED";
    capacityLimit?: number | null;
    held?: number;
    confirmed?: number;
    remaining?: number | null;
  }>[];
}>;

export type DuplicateWarning = Readonly<{
  bookingId: string;
  officialReference: string | null;
  approvalStatus: string;
  matchedSignals: readonly string[];
  score: number;
}>;

type Passenger = {
  ordinal: number;
  name: string | null;
  nationality: string | null;
  birthDate: string | null;
  identityNumber: string | null;
  identityExpiry: string | null;
  ageYears?: number;
};
type AgeBand = Readonly<{ code: "ADULT" | "CHILD" | "INFANT";
  minAgeYears: number; maxAgeYears: number | null }>;

export type Draft = Readonly<{
  customerCollectionMode?: "PARTNER" | "FOURTH_PIRAMIDA";
  id: string;
  partnerCompanyId: string;
  version: number;
  updatedAt: string;
  approvalStatus: "DRAFT" | "CHANGES_REQUESTED";
  officialReference: string | null;
  productId: string | null;
  serviceDate: string | null;
  departureLocalTime: string | null;
  guestLanguageCode?: string;
  adultCount: number;
  childCount: number;
  infantCount: number;
  passengers: readonly Passenger[];
  leadGuestName: string | null;
  leadGuestPhone: string | null;
  leadGuestEmail: string | null;
  partnerReference: string | null;
  notes: string | null;
  tagIds?: string[]; customTags?: string[];
  customerCurrencyCode: string | null;
  customerSellingAmount: string | null;
  declaredPartnerCollectionAmount: string | null;
  expectedFpCollectionAmount: string | null;
  settlementCurrencyCode: string | null;
  pickupHotelName?: string | null;
  roomNumber: string | null;
  requestedCapacityUnits: number | null;
  selectedOptionQuantities?: Readonly<Record<string, number>>;
  selectedOptionPassengerQuantities?: ExtraPassengerQuantities | null;
  selectedOptionChoiceIds: readonly string[];
  promotionCode: string | null;
}>;

export type BookingForm = {
  customerCollectionMode: "PARTNER" | "FOURTH_PIRAMIDA";
  productId: string;
  serviceDate: string;
  departureLocalTime: string;
  guestLanguageCode: string;
  adultCount: number;
  childCount: number;
  infantCount: number;
  passengers: Passenger[];
  leadGuestName: string;
  leadGuestPhone: string;
  leadGuestEmail: string;
  partnerReference: string;
  notes: string;
  tagIds: string[]; customTags: string[];
  customerCurrencyCode: string;
  customerSellingAmount: string;
  declaredPartnerCollectionAmount: string;
  expectedFpCollectionAmount: string;
  settlementCurrencyCode: string;
  pickupHotelName: string;
  roomNumber: string;
  requestedCapacityUnits: string;
  selectedOptionQuantities: Record<string, number>;
  selectedOptionPassengerQuantities: ExtraPassengerQuantities | null;
  selectedOptionChoiceIds: string[];
  promotionCode: string;
};

const emptyForm: BookingForm = {
  customerCollectionMode: "PARTNER",
  productId: "",
  serviceDate: "",
  departureLocalTime: "",
  guestLanguageCode: "en",
  adultCount: 1,
  childCount: 0,
  infantCount: 0,
  passengers: [],
  leadGuestName: "",
  leadGuestPhone: "",
  leadGuestEmail: "",
  partnerReference: "",
  notes: "",
  tagIds: [], customTags: [],
  customerCurrencyCode: "USD",
  customerSellingAmount: "",
  settlementCurrencyCode: "USD",
  declaredPartnerCollectionAmount: "",
  expectedFpCollectionAmount: "",
  pickupHotelName: "",
  roomNumber: "",
  requestedCapacityUnits: "",
  selectedOptionQuantities: {}, selectedOptionPassengerQuantities: {},
  selectedOptionChoiceIds: [],
  promotionCode: "",
};

export const capacityLabels = {
  AVAILABLE: "Available",
  FEW_LEFT: "Few places left",
  FULL: "Full",
  ON_REQUEST: "On request",
  CLOSED: "Closed",
} as const;

function fromDraft(draft: Draft): BookingForm {
  return {
    productId: draft.productId ?? "",
    serviceDate: draft.serviceDate ?? "",
    departureLocalTime: draft.departureLocalTime ?? "",
    guestLanguageCode: draft.guestLanguageCode ?? "en",
    adultCount: draft.adultCount,
    childCount: draft.childCount,
    infantCount: draft.infantCount,
    passengers: draft.passengers.map((passenger) => ({ ...passenger })),
    leadGuestName: draft.leadGuestName ?? "",
    leadGuestPhone: draft.leadGuestPhone ?? "",
    leadGuestEmail: draft.leadGuestEmail ?? "",
    partnerReference: draft.partnerReference ?? "",
    notes: draft.notes ?? "",
    tagIds: draft.tagIds ?? [], customTags: draft.customTags ?? [],
    customerCollectionMode: draft.customerCollectionMode ?? "PARTNER",
    customerCurrencyCode: draft.customerCurrencyCode ?? "",
    customerSellingAmount: draft.customerSellingAmount ?? "",
    declaredPartnerCollectionAmount: draft.declaredPartnerCollectionAmount ?? "",
    expectedFpCollectionAmount: draft.expectedFpCollectionAmount ?? "",
    settlementCurrencyCode: draft.settlementCurrencyCode ?? "USD",
    pickupHotelName: draft.pickupHotelName ?? "",
    roomNumber: draft.roomNumber ?? "",
    requestedCapacityUnits: draft.requestedCapacityUnits?.toString() ?? "",
    selectedOptionQuantities: { ...(draft.selectedOptionQuantities ?? {}) },
    selectedOptionPassengerQuantities: draft.selectedOptionPassengerQuantities ?? null,
    selectedOptionChoiceIds: [...draft.selectedOptionChoiceIds],
    promotionCode: draft.promotionCode ?? "",
  };
}

function nullable(value: string): string | null {
  return value.trim() || null;
}

const readData = readApiData;

function isSyntheticGuideName(name?: string | null): boolean {
  if (!name) return true;
  const trimmed = name.trim();
  return /^Tour Guide/i.test(trimmed) || /\([a-f0-9]{4,}/i.test(trimmed) || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(trimmed);
}

function formatGuideBadge(assignment: { languageCode: string; guideName?: string | null }, locale: string): string {
  const lang = uiDisplayNames([locale], { type: "language" }).of(assignment.languageCode) ?? assignment.languageCode;
  if (!isSyntheticGuideName(assignment.guideName)) {
    return `${lang} (${assignment.guideName!.trim()})`;
  }
  return lang;
}

type BookingDialogProps = Readonly<{
  mode: Mode;
  initialDraftId: string | null;
  initialProductId?: string;
  initialProductName?: string;
  initialProduct?: Product;
  onExit: () => void;
  onSubmitted?: (officialReference: string) => void;
  onSaved?: () => void;
}>;

function BookingDialogEditor({
  mode,
  initialDraftId,
  initialProductId,
  initialProductName,
  initialProduct,
  onExit,
  onSubmitted,
  onSaved,
}: BookingDialogProps) {
  const confirm = useConfirm();
  const translateUi = useT();
  const { locale, ready: languageReady } = useLocalization();
  const base = mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings";

  // Navigation State
  const [activeSection, setActiveSection] = useState<number | null>(0);
  const prevSectionRef = useRef<number | null>(0);
  const [departureMenuOpen, setDepartureMenuOpen] = useState(false);
  const departureMenuRef = useRef<HTMLDivElement>(null);

  // Close departure dropdown on outside click or Escape key
  useEffect(() => {
    if (!departureMenuOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (departureMenuRef.current && !departureMenuRef.current.contains(event.target as Node)) {
        setDepartureMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDepartureMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [departureMenuOpen]);

  // Navigate to section and smooth scroll the dialog body so the section header is at the top
  const navigateToSection = useCallback(function navigateToSection(nextIndex: number | null) {
    prevSectionRef.current = nextIndex;
    setActiveSection(nextIndex);
    if (nextIndex !== null) {
      setTimeout(() => {
        const triggers = document.querySelectorAll<HTMLButtonElement>('[data-booking-editor] h3 > button');
        const targetTrigger = triggers[nextIndex];
        const dialogBody = document.querySelector<HTMLDivElement>('[data-slot="dialog-body"]');
        if (targetTrigger && dialogBody) {
          const triggerRect = targetTrigger.getBoundingClientRect();
          const bodyRect = dialogBody.getBoundingClientRect();
          const targetScrollTop = dialogBody.scrollTop + (triggerRect.top - bodyRect.top) - 12;
          dialogBody.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
          targetTrigger.focus({ preventScroll: true });
        } else if (targetTrigger) {
          targetTrigger.scrollIntoView({ block: "start", behavior: "smooth" });
          targetTrigger.focus({ preventScroll: true });
        }
      }, 70);
    }
  }, [prevSectionRef, setActiveSection]);

  // Auto-scroll when activeSection changes from any other action (e.g. form validation jump)
  useEffect(() => {
    if (activeSection !== null && prevSectionRef.current !== activeSection) {
      prevSectionRef.current = activeSection;
      const timer = setTimeout(() => {
        const triggers = document.querySelectorAll<HTMLButtonElement>('[data-booking-editor] h3 > button');
        const targetTrigger = triggers[activeSection];
        const dialogBody = document.querySelector<HTMLDivElement>('[data-slot="dialog-body"]');
        if (targetTrigger && dialogBody) {
          const triggerRect = targetTrigger.getBoundingClientRect();
          const bodyRect = dialogBody.getBoundingClientRect();
          const targetScrollTop = dialogBody.scrollTop + (triggerRect.top - bodyRect.top) - 12;
          dialogBody.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
        } else if (targetTrigger) {
          targetTrigger.scrollIntoView({ block: "start", behavior: "smooth" });
        }
      }, 70);
      return () => clearTimeout(timer);
    }
    prevSectionRef.current = activeSection;
  }, [activeSection]);

  // Entities & Catalog Lists
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [partners, setPartners] = useState<readonly Partner[]>([]);
  const [currencies, setCurrencies] = useState<readonly Currency[]>([]);
  const [currencyError, setCurrencyError] = useState<string | null>(null);
  const [currencyRetry, setCurrencyRetry] = useState(0);
  const [loadedCurrencyScope, setLoadedCurrencyScope] = useState<string | null>(null);

  // Draft Core State
  const [draftId, setDraftId] = useState<string>(initialDraftId ?? "");
  const [officialReference, setOfficialReference] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [partnerId, setPartnerId] = useState("");

  const [draftApprovalStatus, setDraftApprovalStatus] = useState<string>("DRAFT");
  const [form, setForm] = useState<BookingForm>({ ...emptyForm, productId: initialProductId ?? "" });
  const [roomError, setRoomError] = useState<string | null>(null);
  const bookingDates = usePartnerBookingDates(base, form.productId, mode === "platform" ? partnerId : "", form.serviceDate, mode === "partner" || !!partnerId);
  const [guestLanguages, setGuestLanguages] = useState<string[]>(["en"]);
  const [languageAssignments, setLanguageAssignments] = useState<{ languageCode: string; departureLocalTime: string; guideName?: string | null }[]>([]);
  const [languagesLoading, setLanguagesLoading] = useState(false);
  const [guestLanguageError, setGuestLanguageError] = useState<string | null>(null);
  useEffect(() => {
    if (!form.productId) { setGuestLanguages(["en"]); setLanguageAssignments([]); return; }
    const controller = new AbortController();
    setLanguagesLoading(true); setGuestLanguageError(null);
    const query = form.serviceDate ? `?serviceDate=${form.serviceDate}` : "";
    void fetch(`${base}/products/${form.productId}/guest-languages${query}`, { signal: controller.signal, cache: "no-store" })
      .then(readData<{ guideLanguageMode?: string; defaultDeparture?: string; languages: string[]; assignments: { languageCode: string; departureLocalTime: string; guideName?: string | null }[] }>)
      .then((data) => {
        if (!controller.signal.aborted) {
          setGuestLanguages(data.languages);
          setLanguageAssignments(data.assignments);
          setForm((current) => data.languages.includes(current.guestLanguageCode) ? current : { ...current, guestLanguageCode: data.languages[0] ?? "en" });
        }
      })
      .catch(() => { if (!controller.signal.aborted) { setGuestLanguageError("Guest languages could not be loaded."); setError("Guest languages could not be loaded."); } })
      .finally(() => { if (!controller.signal.aborted) setLanguagesLoading(false); });
    return () => controller.abort();
  }, [base, form.productId, form.serviceDate, form.departureLocalTime]);


  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(initialDraftId));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Step Context Data
  const [schedule, setSchedule] = useState<ScheduleWindow | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [ageBands, setAgeBands] = useState<readonly AgeBand[]>([]);
  const [ageBandError, setAgeBandError] = useState<string | null>(null);
  const [ageBandsLoading, setAgeBandsLoading] = useState(false);
  const [optionGroups, setOptionGroups] = useState<readonly OptionGroup[]>([]);
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [optionError, setOptionError] = useState<string | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [loadedOptionsFor, setLoadedOptionsFor] = useState<string | null>(null);
  const [documentRequirements, setDocumentRequirements] = useState<readonly DocumentRequirement[]>(
    [],
  );
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [documentRetryKey, setDocumentRetryKey] = useState(0);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [loadedDocumentsFor, setLoadedDocumentsFor] = useState<string | null>(null);
  const [documentUploadState, setDocumentUploadState] = useState<{
    loading: boolean;
    busy: boolean;
    missingCount: number;
    uploadedCount: number;
  }>({ loading: false, busy: false, missingCount: -1, uploadedCount: 0 });
  const [documentRequirementError, setDocumentRequirementError] = useState(false);
  const [quoteResult, setQuoteResult] = useState<{ key: string; data: Quote | null; error: string | null } | null>(null);
  const [quoteRetry, setQuoteRetry] = useState(0);
  const submitting = useRef(false);
  const [duplicateWarnings, setDuplicateWarnings] = useState<readonly DuplicateWarning[]>([]);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const [acknowledgeDuplicate, setAcknowledgeDuplicate] = useState(false);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);

  const [changeRequest, setChangeRequest] = useState<{
    reason: string;
    affectedSections: readonly string[];
  } | null>(null);
  const [changeRequestLoading, setChangeRequestLoading] = useState(false);
  const [changeRequestError, setChangeRequestError] = useState<string | null>(null);
  const [changeRequestRetry, setChangeRequestRetry] = useState(0);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [uploadLater, setUploadLater] = useState(false);
  const [pickupOpen, setPickupOpen] = useState(false);
  const openedChangeRequest = useRef("");

  const applicableDocumentRequirements = useMemo(() => documentRequirements.filter((item) => item.scope !== "PASSENGER" ||
    form.adultCount > 0 && item.adultRequirement !== "NOT_REQUIRED" || form.childCount > 0 && item.childRequirement !== "NOT_REQUIRED" || form.infantCount > 0 && item.infantRequirement !== "NOT_REQUIRED"), [documentRequirements, form.adultCount, form.childCount, form.infantCount]);
  const hasRequiredDocuments = useMemo(() => {
    return applicableDocumentRequirements.some((item) => {
      if (item.scope === "BOOKING") {
        return item.isRequired;
      }
      return (
        (form.adultCount > 0 && item.adultRequirement === "REQUIRED") ||
        (form.childCount > 0 && item.childRequirement === "REQUIRED") ||
        (form.infantCount > 0 && item.infantRequirement === "REQUIRED")
      );
    });
  }, [applicableDocumentRequirements, form.adultCount, form.childCount, form.infantCount]);

  const documentsReady = useMemo(() => {
    if (!hasRequiredDocuments) return true;
    if (uploadLater) return true;
    if (documentUploadState.loading) return false;
    if (documentUploadState.missingCount > 0) return false;
    if (documentUploadState.missingCount === -1) return false;
    return documentUploadState.uploadedCount > 0;
  }, [hasRequiredDocuments, uploadLater, documentUploadState]);

  useEffect(() => {
    if (uploadLater || (documentUploadState.uploadedCount > 0 && documentUploadState.missingCount === 0)) {
      setDocumentRequirementError(false);
    }
  }, [uploadLater, documentUploadState.uploadedCount, documentUploadState.missingCount]);
  // Search Filters inside steps
  const [productSearch, setProductSearch] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [productNextCursor, setProductNextCursor] = useState<string | null>(null);
  const [productTotal, setProductTotal] = useState(0);
  const [selectedProductRecord, setSelectedProductRecord] = useState<Product | null>(null);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [productLoadError, setProductLoadError] = useState<string | null>(null);
  const [productRetry, setProductRetry] = useState(0);
  const productSequence = useRef(0);
  const productListRef = useRef<HTMLDivElement | null>(null);
  const productSentinelRef = useRef<HTMLDivElement | null>(null);
  const productMoreController = useRef<AbortController | null>(null);
  const nextProductCursorRef = useRef<string | null>(null);
  const loadingMoreProductsRef = useRef(false);
  const productsRef = useRef<readonly Product[]>([]);
  type ProductPage = { items: readonly Product[]; selected: Product | null; total: number; nextCursor: string | null };

  useEffect(() => { productsRef.current = products; }, [products]);
  useEffect(() => { const timer = setTimeout(() => setProductQuery(productSearch.trim()), 250);
    return () => clearTimeout(timer); }, [productSearch]);

  // Partner reservations only need the selected tour; the platform picker owns the browsable list.
  useEffect(() => {
    if (mode !== "partner") return;
    if (initialProduct && initialProduct.id === form.productId) {
      setSelectedProductRecord(initialProduct);
      return;
    }
    if (!languageReady || !form.productId) {
      setProducts([]);
      setSelectedProductRecord(null);
      return;
    }
    const controller = new AbortController();
    const sequence = ++productSequence.current;
    productMoreController.current?.abort();
    loadingMoreProductsRef.current = false;
    setLoadingMoreProducts(false);
    setLoadingProducts(true);
    setProductLoadError(null);
    const params = new URLSearchParams({ selectedOnly: "1", selectedId: form.productId, locale });
    void fetch(`/api/partner/catalog/lookup?${params}`, { cache: "no-store", signal: controller.signal })
      .then(readData<ProductPage>)
      .then((page) => {
        if (sequence !== productSequence.current || controller.signal.aborted) return;
        setProducts(page.items);
        setSelectedProductRecord(page.selected ?? page.items[0] ?? null);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && sequence === productSequence.current) {
          setProductLoadError(requestErrorMessage(cause, "Unable to load products."));
        }
      })
      .finally(() => { if (sequence === productSequence.current) setLoadingProducts(false); });
    return () => controller.abort();
  }, [form.productId, initialProduct, languageReady, locale, mode]);

  // Platform picker: load the first page only. Selecting a tour never resets the list or scroll position.
  useEffect(() => {
    if (mode !== "platform" || !languageReady) return;
    const controller = new AbortController();
    const sequence = ++productSequence.current;
    productMoreController.current?.abort();
    productMoreController.current = null;
    loadingMoreProductsRef.current = false;
    nextProductCursorRef.current = null;
    setProductNextCursor(null);
    setLoadingMoreProducts(false);
    setLoadingProducts(true);
    setProductLoadError(null);
    setProducts([]);
    setProductTotal(0);
    productListRef.current?.scrollTo({ top: 0 });

    const params = new URLSearchParams({
      paged: "1", limit: String(PRODUCT_PAGE_SIZE), search: productQuery, status: "PUBLISHED",
    });
    void fetch(`/api/platform/catalog/products/lookup?${params}`, { cache: "no-store", signal: controller.signal })
      .then(readData<ProductPage>)
      .then((page) => {
        if (sequence !== productSequence.current || controller.signal.aborted) return;
        setProducts(page.items);
        nextProductCursorRef.current = page.nextCursor;
        setProductNextCursor(page.nextCursor);
        setProductTotal(page.total);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && sequence === productSequence.current) {
          setProductLoadError(requestErrorMessage(cause, "Unable to load products."));
        }
      })
      .finally(() => { if (sequence === productSequence.current) setLoadingProducts(false); });
    return () => {
      controller.abort();
      productMoreController.current?.abort();
    };
  }, [languageReady, mode, productQuery, productRetry]);

  // Keep the selected tour visible even when it is outside the current search or loaded page.
  useEffect(() => {
    if (mode !== "platform") return;
    if (!form.productId) {
      setSelectedProductRecord(null);
      return;
    }
    if (selectedProductRecord?.id === form.productId) return;
    const known = productsRef.current.find((item) => item.id === form.productId);
    if (known) {
      setSelectedProductRecord(known);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ productId: form.productId });
    void fetch(`/api/platform/catalog/products/lookup?${params}`, { cache: "no-store", signal: controller.signal })
      .then(readData<readonly Product[]>)
      .then((rows) => {
        if (controller.signal.aborted) return;
        const match = rows.find((item) => item.id === form.productId);
        if (match) setSelectedProductRecord(match);
      })
      .catch(() => { /* Selection metadata is optional; never block the picker on it. */ });
    return () => controller.abort();
  }, [form.productId, mode, selectedProductRecord]);

  const loadMoreProducts = useCallback(function loadMoreProducts() {
    if (mode !== "platform" || loadingMoreProductsRef.current) return;
    const cursor = nextProductCursorRef.current;
    if (!cursor) return;
    const sequence = productSequence.current;
    const controller = new AbortController();
    productMoreController.current?.abort();
    productMoreController.current = controller;
    loadingMoreProductsRef.current = true;
    setLoadingMoreProducts(true);
    setProductLoadError(null);
    const params = new URLSearchParams({
      paged: "1", limit: String(PRODUCT_PAGE_SIZE), search: productQuery, cursor, status: "PUBLISHED",
    });
    void fetch(`/api/platform/catalog/products/lookup?${params}`, { cache: "no-store", signal: controller.signal })
      .then(readData<ProductPage>)
      .then((page) => {
        if (sequence !== productSequence.current || controller.signal.aborted) return;
        setProducts((current) => {
          const ids = new Set(current.map((item) => item.id));
          const additions = page.items.filter((item) => !ids.has(item.id));
          return additions.length ? [...current, ...additions] : current;
        });
        const nextCursor = page.nextCursor === cursor ? null : page.nextCursor;
        nextProductCursorRef.current = nextCursor;
        setProductNextCursor(nextCursor);
        setProductTotal(page.total);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted && sequence === productSequence.current) {
          setProductLoadError(requestErrorMessage(cause, "Unable to load more tours."));
        }
      })
      .finally(() => {
        if (productMoreController.current === controller) {
          productMoreController.current = null;
          loadingMoreProductsRef.current = false;
          setLoadingMoreProducts(false);
        }
      });
  }, [mode, productQuery]);

  // Fetch the next page before the admin reaches the end of the list.
  useEffect(() => {
    if (mode !== "platform" || !productNextCursor || loadingProducts || productLoadError) return;
    const root = productListRef.current;
    const target = productSentinelRef.current;
    if (!root || !target) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMoreProducts();
    }, { root, rootMargin: "0px 0px 200px 0px", threshold: 0 });
    observer.observe(target);
    return () => observer.disconnect();
  }, [loadMoreProducts, loadingMoreProducts, loadingProducts, mode, productLoadError, productNextCursor]);

  // Initial Data Load
  useEffect(() => {
    if (mode !== "platform") return;
    const controller = new AbortController();
    void fetch("/api/platform/partners/lookup", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as { data?: readonly Partner[] | { items: readonly Partner[] } } | null;
        if (!response.ok || !payload) return;
        const data = payload.data;
        const list: readonly Partner[] = Array.isArray(data)
          ? data
          : Array.isArray((data as { items?: readonly Partner[] })?.items)
            ? (data as { items: readonly Partner[] }).items
            : [];
        if (!controller.signal.aborted) {
          setPartners(list);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [mode]);
  useEffect(() => {
    if (!languageReady || !initialDraftId) return;
    const controller = new AbortController();
    setLoading(true); setError(null);
    void (async () => {
      try {
        const found = await fetch(`${base}/drafts/${encodeURIComponent(initialDraftId)}`, { cache: "no-store", signal: controller.signal }).then(readData<Draft>);
        if (controller.signal.aborted) return;
        setDraftId(found.id); setOfficialReference(found.officialReference ?? null); setVersion(found.version);
        setPartnerId(found.partnerCompanyId); setDraftApprovalStatus(found.approvalStatus); setForm(fromDraft(found));
        setRoomError(validateRoomNumber(found.roomNumber ?? "", false));
      } catch (cause) { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load reservation context.")); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [base, initialDraftId, locale, languageReady]);

  // Form field updater
  const update = useCallback(async function update<K extends keyof BookingForm>(key: K, value: BookingForm[K]) {
    if (mode === "partner" && key === "productId") return;
    if (key === "roomNumber" && typeof value === "string") {
      setRoomError(validateRoomNumber(value, false));
    }
    setForm((current) => ({
      ...current,
      [key]: value,
      ...(key === "adultCount" || key === "childCount" || key === "infantCount" || key === "productId"
        ? { passengers: [] } : {}),
      ...(key === "productId" || key === "serviceDate" ? { departureLocalTime: "" } : {}),
      ...(key === "productId"
        ? {
            selectedOptionChoiceIds: [], selectedOptionQuantities: {}, selectedOptionPassengerQuantities: {},
            requestedCapacityUnits: "",
            promotionCode: "",
          }
        : {}),
    }));
    if (key === "productId" || key === "serviceDate") {
      setDepartureMenuOpen(false);
    }
    setDirty(true);
    setNotice(null);
  }, [mode, setRoomError, setForm, setDepartureMenuOpen, setDirty, setNotice]);


  useEffect(() => {
    if (!form.productId) { setAgeBands([]); setAgeBandError(null); return; }
    let active = true;
    setAgeBands([]); setAgeBandError(null); setAgeBandsLoading(true);
    fetch(`${base}/products/${encodeURIComponent(form.productId)}/age-bands`, { cache: "no-store" })
      .then(readData<readonly AgeBand[]>)
      .then((rows) => { if (active) setAgeBands(rows); })
      .catch((cause: unknown) => { if (active) setAgeBandError(requestErrorMessage(cause, "Unable to load age rules.")); })
      .finally(() => { if (active) setAgeBandsLoading(false); });
    return () => { active = false; };
  }, [base, form.productId]);

  // Toggle option selection
  const toggleOption = useCallback(function toggleOption(group: OptionGroup, choiceId: string) {
    setForm((current) => {
      const groupIds = new Set(group.choices.map((choice) => choice.id));
      const others = current.selectedOptionChoiceIds.filter((id) => !groupIds.has(id));
      const selected = current.selectedOptionChoiceIds.includes(choiceId);
      return {
        ...current,
        selectedOptionChoiceIds: selected
          ? group.selectionMode === "SINGLE" ? others : current.selectedOptionChoiceIds.filter(id => id !== choiceId)
          : group.selectionMode === "SINGLE"
            ? [...others, choiceId]
            : [...current.selectedOptionChoiceIds, choiceId],
      };
    });
    setDirty(true);
    setNotice(null);
  }, [setForm, setDirty, setNotice]);

  // Load schedule window when productId or serviceDate changes
  useEffect(() => {
    if (!form.productId || !form.serviceDate) {
      setSchedule(null)
      setScheduleError(null);
      setScheduleLoading(false);
      return;
    }
    let active = true;
    setSchedule(null);
    setScheduleError(null);
    setScheduleLoading(true);
    fetch(
      `${base}/products/${encodeURIComponent(form.productId)}/window?date=${encodeURIComponent(form.serviceDate)}${mode === "platform" ? `&partnerCompanyId=${encodeURIComponent(partnerId)}` : ""}`,
      { cache: "no-store" },
    )
      .then(readData<ScheduleWindow>)
      .then((w) => {
        if (active) setSchedule(w);
      })
      .catch((cause: unknown) => {
        if (active) setScheduleError(requestErrorMessage(cause, "Unable to check this date."));
      })
      .finally(() => {
        if (active) setScheduleLoading(false);
      });
    return () => {
      active = false;
    };
  }, [base, form.productId, form.serviceDate, mode, partnerId]);

  const needsExtras = Boolean(form.serviceDate || initialDraftId);
  const currencyScope = `${base}:${locale}:${currencyRetry}`;
  const currencyReady = loadedCurrencyScope === currencyScope;
  useEffect(() => {
    if (!languageReady || !needsExtras) return;
    const controller = new AbortController();
    setCurrencyError(null);
    void fetch(`${base}/settlement-currencies`, { cache: "no-store", signal: controller.signal })
      .then(readData<readonly Currency[]>).then(value => {
        if (!controller.signal.aborted) {
          setCurrencies(value);
          setLoadedCurrencyScope(currencyScope);
        }
      }).catch(cause => {
        if (!controller.signal.aborted) setCurrencyError(requestErrorMessage(cause, "Unable to load settlement currencies."));
      });
    return () => controller.abort();
  }, [base, currencyScope, languageReady, needsExtras]);
  const optionsScope = form.productId && (mode === "partner" || partnerId)
    ? `${form.productId}:${mode === "platform" ? partnerId : ""}:${optionsRetry}` : null;
  const documentsScope = form.productId ? `${form.productId}:${documentRetryKey}` : null;
  const documentRulesReady = documentsScope !== null && loadedDocumentsFor === documentsScope;
  // A chosen date gives extras time to arrive before the booking's final step.
  useEffect(() => {
    setOptionGroups([]); setOptionError(null); setOptionsLoading(false); setLoadedOptionsFor(null);
    if (!needsExtras || !optionsScope) return;
    const controller = new AbortController();
    setOptionsLoading(true);
    const query = mode === "platform" ? `?partnerCompanyId=${encodeURIComponent(partnerId)}` : "";
    fetch(`${base}/products/${encodeURIComponent(form.productId)}/options${query}`, {
      cache: "no-store", signal: controller.signal,
    })
      .then(readData<readonly OptionGroup[]>)
      .then((groups) => {
        if (!validateBookingOptionGroups(groups)) throw new Error("The extra-service response is invalid. Retry loading.");
        if (!controller.signal.aborted) {
          setOptionGroups(groups.filter(group => group.choices.length > 0));
          setLoadedOptionsFor(optionsScope);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setOptionError(requestErrorMessage(cause, "Unable to load options."));
      }).finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [base, form.productId, mode, partnerId, needsExtras, optionsScope]);

  // Load Document Requirements
  useEffect(() => {
    setDocumentRequirements([]); setDocumentError(null); setDocumentsLoading(false); setLoadedDocumentsFor(null);
    if (!needsExtras || !documentsScope) return;
    const controller = new AbortController();
    setDocumentsLoading(true);
    setDocumentError(null);
    fetch(`${base}/products/${encodeURIComponent(form.productId)}/document-requirements`, {
      cache: "no-store", signal: controller.signal,
    })
      .then(readData<readonly DocumentRequirement[]>)
      .then((items) => {
        if (!controller.signal.aborted) {
          setDocumentRequirements(items);
          setLoadedDocumentsFor(documentsScope);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setDocumentError(requestErrorMessage(cause, "Unable to load document rules."));
      }).finally(() => { if (!controller.signal.aborted) setDocumentsLoading(false); });
    return () => controller.abort();
  }, [base, form.productId, needsExtras, documentsScope]);

  // Load Duplicate Check
  useEffect(() => {
    if (!draftId) {
      setDuplicateWarnings([]);
      setDuplicateError(null);
      return;
    }
    let active = true;
    fetch(`${base}/drafts/${encodeURIComponent(draftId)}/duplicate-check`, { cache: "no-store" })
      .then(readData<readonly DuplicateWarning[]>)
      .then((rows) => {
        if (active) setDuplicateWarnings(rows);
      })
      .catch((cause: unknown) => {
        if (active) setDuplicateError(requestErrorMessage(cause, "Unable to check likely duplicates."));
      });
    return () => {
      active = false;
    };
  }, [base, draftId, version]);

  // Load Changes Requested Context
  useEffect(() => {
    if (!draftId || draftApprovalStatus !== "CHANGES_REQUESTED") {
      setChangeRequest(null);
      setChangeRequestError(null); setChangeRequestLoading(false);
      return;
    }
    let active = true;
    setChangeRequestLoading(true); setChangeRequestError(null);
    fetch(`${base}/drafts/${encodeURIComponent(draftId)}/change-request`, { cache: "no-store" })
      .then(readData<{ reason: string; affectedSections: readonly string[] }>)
      .then((data) => {
        if (active) {
          setChangeRequest(data);
          if (openedChangeRequest.current !== draftId) {
            openedChangeRequest.current = draftId;
            const targetSec = changeRequestSection(data.affectedSections[0] ?? "SERVICE");
            prevSectionRef.current = targetSec;
            setActiveSection(targetSec);
            setDocumentsOpen(data.affectedSections.includes("DOCUMENTS"));
            setPickupOpen(data.affectedSections.includes("PICKUP"));
          }
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setChangeRequest(null);
          setChangeRequestError(requestErrorMessage(cause, "Unable to load Platform review instructions."));
        }
      }).finally(() => { if (active) setChangeRequestLoading(false); });
    return () => {
      active = false;
    };
  }, [base, draftId, draftApprovalStatus, changeRequestRetry]);

  const bookingFieldRules: readonly FieldErrorRule[] = [
    { pattern: /partner agency|partner company|select a partner/i, selector: "#partner-picker", section: 0 },
    { pattern: /product|tour.*product|select a tour|choose a tour|tour access|no longer published/i, selector: "[data-tour-picker]", section: 0 },
    { pattern: /service date|tour date|choose a date|date is full|date and participants|positive capacity/i, selector: "#service-date", section: 0 },
    { pattern: /tour time slot|departure|local time|departure slot|choose a departure/i, selector: "#departure-time", section: 0 },
    { pattern: /capacity|seats available|seats left|seat limit|reduce.*guest/i, selector: "[data-adult-count]", section: 0 },
    { pattern: /child.*age|age.*child|infant|passenger/i, selector: "[data-child-age]", section: 0 },
    { pattern: /guide language|guest language|required guest language/i, selector: "[data-guest-language]", section: 0 },
    { pattern: /lead guest|guest name|contact name|enter a lead guest/i, selector: "#lead-name", section: 1 },
    { pattern: /whatsapp|phone|calling code|country code/i, selector: "#lead-phone", section: 1 },
    { pattern: /room/i, selector: "#room-no", section: 1, openNested: () => setPickupOpen(true) },
    { pattern: /pickup|hotel/i, selector: "#pickup-hotel", section: 1, openNested: () => setPickupOpen(true) },
    { pattern: /document/i, selector: "[data-booking-documents]", section: 2, openNested: () => setDocumentsOpen(true) },
    { pattern: /option|choice|extra/i, selector: "[data-option-group]", section: 2 },
    { pattern: /collection|expected fp|collection amount|currency/i, selector: "#fp-coll", section: 2 },
    { pattern: /duplicate/i, selector: "#duplicate-warning-banner, #duplicate-warning-payment", section: 1 },
  ];

  const handleSaveDraft = useCommittedCallback(async function handleSaveDraft(keepBusy = false, silent = false): Promise<Pick<Draft, "id" | "version"> | null> {
    if (mode === "platform" && !partnerId) {
      const msg = "Please select the Partner company before saving.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Partner required"),
        targetSelector: "#partner-picker",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      setActiveSection(0);
      return null;
    }

    const phoneProblem = validateWhatsAppNumber(form.leadGuestPhone);
    const inputProblem = phoneProblem ??
      (mode === "partner" || form.customerCollectionMode === "FOURTH_PIRAMIDA" ? validateCollectionAmount(form.expectedFpCollectionAmount) : null);
    if (inputProblem) {
      reportFormError({ error: inputProblem, translate: translateUi, fieldRules: bookingFieldRules,
        targetSelector: phoneProblem ? "#lead-phone" : "#fp-coll", targetSection: phoneProblem ? 1 : 2,
        openSection: section => setActiveSection(section) });
      setError(inputProblem);
      return null;
    }

    if (form.roomNumber?.trim()) {
      const roomErr = validateRoomNumber(form.roomNumber);
      if (roomErr) {
        reportFormError({
          error: roomErr,
          translate: translateUi,
          title: translateUi("Invalid Room Number"),
          targetSelector: "#room-no",
          targetSection: 1,
          openSection: (s) => setActiveSection(s),
          fieldRules: bookingFieldRules,
        });
        setError(roomErr);
        setPickupOpen(true);
        return null;
      }
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const hasFpAmount = Boolean(form.expectedFpCollectionAmount && !validateCollectionAmount(form.expectedFpCollectionAmount));
      const effectiveMode = mode === "partner"
        ? (hasFpAmount ? "FOURTH_PIRAMIDA" : "PARTNER")
        : form.customerCollectionMode;

      const fields = {
        productId: nullable(form.productId),
        serviceDate: nullable(form.serviceDate),
        departureLocalTime: nullable(form.departureLocalTime),
        adultCount: form.adultCount,
        guestLanguageCode: form.guestLanguageCode,
        childCount: form.childCount,
        infantCount: form.infantCount,
        passengers: form.passengers,
        leadGuestName: nullable(form.leadGuestName),
        leadGuestPhone: nullable(normalizeWhatsAppNumber(form.leadGuestPhone)),
        leadGuestEmail: null,
        partnerReference: nullable(form.partnerReference),
        notes: nullable(form.notes),
        tagIds: form.tagIds, customTags: form.customTags,
        customerCollectionMode: effectiveMode,
        customerCurrencyCode: effectiveMode === "FOURTH_PIRAMIDA" ? (form.customerCurrencyCode.toUpperCase() || "USD") : null,
        customerSellingAmount: null,
        declaredPartnerCollectionAmount: null,
        expectedFpCollectionAmount: effectiveMode === "FOURTH_PIRAMIDA" ? nullable(form.expectedFpCollectionAmount) : null,
        settlementCurrencyCode: form.settlementCurrencyCode,
        pickupHotelName: nullable(form.pickupHotelName),
        roomNumber: nullable(form.roomNumber),
        requestedCapacityUnits: 1,
        selectedOptionChoiceIds: form.selectedOptionChoiceIds,
        selectedOptionQuantities: form.selectedOptionQuantities, selectedOptionPassengerQuantities: form.selectedOptionPassengerQuantities,
        promotionCode: null,
      };

      const response = await fetch(
        draftId ? `${base}/drafts/${encodeURIComponent(draftId)}` : `${base}/drafts`,
        {
          method: draftId ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            draftId
              ? { ...fields, version }
              : mode === "platform"
                ? { ...fields, partnerCompanyId: partnerId }
                : fields,
          ),
        },
      );

      const saved = await readData<Draft>(response);
      setDraftId(saved.id);
      setOfficialReference(saved.officialReference ?? null);
      setVersion(saved.version);
      setPartnerId(saved.partnerCompanyId);
      setDraftApprovalStatus(saved.approvalStatus);
      setForm(fromDraft(saved));
      setDirty(false);
      if (!silent) {
        setNotice("Draft saved successfully.");
        toast.success(translateUi("Draft saved successfully."));
      }
      await completeSavedCallback(() => onSaved?.());
      return { id: saved.id, version: saved.version };
    } catch (cause) {
      const res = reportFormError({
        error: cause,
        translate: translateUi,
        title: translateUi("Unable to save draft"),
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(res.rawMessage);
      return null;
    } finally {
      if (!keepBusy) setBusy(false);
    }
  });

  const selectedProduct = selectedProductRecord?.id === form.productId
    ? selectedProductRecord
    : products.find((item) => item.id === form.productId);

  const totalPax = form.adultCount + form.childCount + form.infantCount;
  const ageDescription = useCallback((code: AgeBand["code"]) => {
    const band = ageBands.find((item) => item.code === code);
    return band ? translateUi("Age {range}", { range: `${band.minAgeYears}${band.maxAgeYears === null ? "+" : `–${band.maxAgeYears}`}` }) :
      translateUi("No specific age range");
  }, [ageBands, translateUi]);

  const departure = schedule?.departures.find((item) => item.localTime === form.departureLocalTime);
  const availableSeats = (() => {
    if (!schedule) return null;
    const depRemaining = departure && departure.remaining !== undefined && departure.remaining !== null ? departure.remaining : null;
    const dayRemaining = schedule.remaining !== undefined && schedule.remaining !== null ? schedule.remaining : null;
    if (depRemaining !== null && dayRemaining !== null) {
      return Math.max(0, Math.min(depRemaining, dayRemaining));
    }
    return depRemaining !== null ? Math.max(0, depRemaining) : (dayRemaining !== null ? Math.max(0, dayRemaining) : null);
  })();
  const isDateClosedOrFull = Boolean(
    schedule && (schedule.state === "CLOSED" || schedule.capacityState === "CLOSED" || schedule.capacityState === "FULL")
  );
  const isDepartureSelected = Boolean(
    schedule && (!schedule.departures.length || form.departureLocalTime)
  );
  const showTravelers = Boolean(
    form.serviceDate && schedule && !isDateClosedOrFull && isDepartureSelected
  );
  const hasDate = Boolean((bookingDates.selectedDay ? bookingDates.selectedDay.bookable : Boolean(form.serviceDate && schedule)) && form.productId && (mode === "partner" || partnerId) && form.serviceDate && schedule &&
    !scheduleError && schedule.state !== "CLOSED" && schedule.capacityState !== "FULL" && schedule.capacityState !== "CLOSED" &&
    (schedule.serviceMode !== "SCHEDULED" && !schedule.departures.length || departure && departure.capacityState !== "FULL" && departure.capacityState !== "CLOSED") &&
    totalPax > 0 &&
    (availableSeats === null || totalPax <= availableSeats));
  const agesReady = true;
  const languageReadyForDeparture = !languagesLoading && !guestLanguageError && guestLanguages.includes(form.guestLanguageCode);
  const hasContact = hasDate && agesReady && languageReadyForDeparture && Boolean(form.leadGuestName.trim()) && !validateWhatsAppNumber(form.leadGuestPhone, true) && Boolean(form.pickupHotelName.trim());
  const optionsReady = optionsScope !== null && loadedOptionsFor === optionsScope && !optionsLoading && !optionError && optionGroups.every((group) => !group.isRequired || group.choices.some((choice) => form.selectedOptionChoiceIds.includes(choice.id)));
  const hasFpAmount = Boolean(form.expectedFpCollectionAmount && !validateCollectionAmount(form.expectedFpCollectionAmount));
  const collectionReady = mode === "partner"
    ? (!form.expectedFpCollectionAmount || hasFpAmount)
    : form.customerCollectionMode === "PARTNER" || hasFpAmount;
  const section = activeSection !== null ? activeSection : (!hasDate || !agesReady || !languageReadyForDeparture ? 0 : 0);
  const guestCountLabel = totalPax === 1 ? translateUi("1 guest") : translateUi("{count} guests", { count: totalPax });
  const dateSummary = form.serviceDate ? new Date(form.serviceDate + "T12:00:00").toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) + (form.departureLocalTime ? " · " + form.departureLocalTime : "") + " · " + guestCountLabel : translateUi("Choose a date and participants");

  // Only pricing inputs trigger calculation. Guest/contact/payment edits do not send personal data or create drafts.
  const pricingKey = !loading && hasDate && agesReady && languageReadyForDeparture && optionsReady ? JSON.stringify({
    ...(mode === "platform" ? { partnerCompanyId: partnerId } : {}), productId: form.productId, serviceDate: form.serviceDate,
    adultCount: form.adultCount, childCount: form.childCount, infantCount: form.infantCount,
    selectedOptionChoiceIds: [...form.selectedOptionChoiceIds].sort(), selectedOptionQuantities: form.selectedOptionQuantities, selectedOptionPassengerQuantities: form.selectedOptionPassengerQuantities,
    // Clean existing drafts submit their stored terms; edits use the editor's save contract above.
    requestedCapacityUnits: draftId && !dirty ? (form.requestedCapacityUnits ? Number(form.requestedCapacityUnits) : null) : 1,
    settlementCurrencyCode: form.settlementCurrencyCode,
    promotionCode: draftId && !dirty ? nullable(form.promotionCode) : null,
  }) : "";
  const quote = pricingKey && quoteResult?.key === pricingKey ? quoteResult.data : null;
  const quoteError = pricingKey && quoteResult?.key === pricingKey ? quoteResult.error : null;
  const quotePending = Boolean(pricingKey && !quote && !quoteError);
  useEffect(() => {
    if (!pricingKey) return;
    const controller = new AbortController();
    setQuoteResult({ key: pricingKey, data: null, error: null });
    const timer = setTimeout(() => {
      void fetch(`${base}/quote-preview`, { method: "POST", headers: { "content-type": "application/json" },
        body: pricingKey, signal: controller.signal }).then(readData<Quote>).then((data) => {
          if (!validBookingQuote(data)) throw new Error("The Booking quote response is invalid. Retry pricing.");
          if (!controller.signal.aborted) setQuoteResult({ key: pricingKey, data, error: null });
        }).catch((cause: unknown) => {
          if (!controller.signal.aborted) setQuoteResult({ key: pricingKey, data: null,
            error: requestErrorMessage(cause, "Unable to calculate the B2B quote.") });
        });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base, pricingKey, quoteRetry]);
  const reviewReady = draftApprovalStatus !== "CHANGES_REQUESTED" || Boolean(changeRequest && !changeRequestLoading && !changeRequestError);
  function openRequestedSection(index: number, code: string) {
    navigateToSection(index);
    if (code === "DOCUMENTS") {
      setDocumentsOpen(true);
      setTimeout(() => {
        const el = document.querySelector('[data-booking-documents]');
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    }
    if (code === "PICKUP") {
      setPickupOpen(true);
      setTimeout(() => {
        const el = document.querySelector('#pickup-hotel');
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 100);
    }
    if (code === "GUESTS") {
      setTimeout(() => {
        const el = document.querySelector<HTMLInputElement>('#lead-name');
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.focus({ preventScroll: true });
        }
      }, 100);
    }
  }

  function validateClientBooking(effectiveAcknowledge = acknowledgeDuplicate): boolean {
    if (mode === "platform" && !partnerId) {
      const msg = "Please select a partner agency.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Partner required"),
        targetSelector: "#partner-picker",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (!form.productId) {
      const msg = "Please select a tour product.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Tour product required"),
        targetSelector: "[data-tour-picker]",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (!form.serviceDate || !bookingDates.selectedDay?.bookable) {
      const msg = "Please choose a tour service date.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Tour date required"),
        targetSelector: "#service-date",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (totalPax <= 0) {
      const msg = "Please add at least one guest (adults, children, or infants).";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Participants required"),
        targetSelector: "[data-adult-count]",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (schedule && (schedule.state === "CLOSED" || schedule.capacityState === "FULL" || schedule.capacityState === "CLOSED")) {
      const msg = "The selected date is unavailable or fully booked.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Date unavailable"),
        targetSelector: "#service-date",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (schedule?.serviceMode === "SCHEDULED" && schedule.departures.length > 0 && !form.departureLocalTime) {
      const msg = "Please select a tour time slot for this date.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Tour time slot required"),
        targetSelector: "#departure-time",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (departure && (departure.capacityState === "FULL" || departure.capacityState === "CLOSED")) {
      const msg = "This tour time slot is fully booked. Please choose another time.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Tour time slot full"),
        targetSelector: "#departure-time",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (availableSeats !== null && totalPax > availableSeats) {
      const msg = translateUi("Only {count} seats available for this tour time slot. Please reduce your guest count.", { count: availableSeats });
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Capacity limit exceeded"),
        targetSelector: "[data-adult-count]",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (!languageReadyForDeparture) {
      const msg = "Please choose a supported guest language for this tour.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Language required"),
        targetSelector: "[data-guest-language]",
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (!form.leadGuestName.trim()) {
      const msg = "Please enter the lead guest full name.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Lead guest name required"),
        targetSelector: "#lead-name",
        targetSection: 1,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    const phoneProblem = validateWhatsAppNumber(form.leadGuestPhone, true);
    if (phoneProblem) {
      const msg = phoneProblem;
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("WhatsApp number required"),
        targetSelector: "#lead-phone",
        targetSection: 1,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (!form.pickupHotelName.trim()) {
      const msg = "Please enter the hotel name.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Hotel name required"),
        targetSelector: "#pickup-hotel",
        targetSection: 1,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (form.roomNumber?.trim()) {
      const roomErr = validateRoomNumber(form.roomNumber);
      if (roomErr) {
        reportFormError({
          error: roomErr,
          translate: translateUi,
          title: translateUi("Invalid Room Number"),
          targetSelector: "#room-no",
          targetSection: 1,
          openSection: (s) => setActiveSection(s),
          fieldRules: bookingFieldRules,
        });
        setError(roomErr);
        setPickupOpen(true);
        return false;
      }
    }
    if (!optionsReady) {
      const msg = "Please select all required tour options before submitting.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Required options"),
        targetSelector: "[data-option-group]",
        targetSection: 1,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (!collectionReady) {
      const msg = validateCollectionAmount(form.expectedFpCollectionAmount, true) ?? "Please enter a valid positive collection amount for Fourth Piramida.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Collection amount required"),
        targetSelector: "#fp-coll",
        targetSection: 2,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    if (duplicateWarnings.length > 0 && !effectiveAcknowledge) {
      setDuplicateConfirmOpen(true);
      return false;
    }
    if (!documentRulesReady) {
      setActiveSection(2);
      setError(documentError ?? "Loading document rules…");
      return false;
    }
    if (!currencyReady) {
      setActiveSection(2);
      setError(currencyError ?? "Loading settlement currencies…");
      return false;
    }
    if (hasRequiredDocuments && !documentsReady) {
      const msg = "Please upload required documents or choose Upload later (due 12h prior).";
      setDocumentRequirementError(true);
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Required documents"),
        targetSelector: "[data-booking-documents]",
        targetSection: 2,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return false;
    }
    return true;
  }

  async function handleSubmitReservation(forceAcknowledge = false) {
    if (submitting.current || busy) return;
    setError(null); setNotice(null);

    const effectiveAcknowledge = forceAcknowledge || acknowledgeDuplicate;

    if (!validateClientBooking(effectiveAcknowledge)) {
      return;
    }

    if (!reviewReady) {
      const msg = "Please review the requested changes before resubmitting.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Review required"),
        targetSection: 0,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return;
    }

    if (!quote) {
      const msg = "Pricing is currently unavailable. Please check your connection and retry.";
      reportFormError({
        error: msg,
        translate: translateUi,
        title: translateUi("Quote unavailable"),
        targetSection: 1,
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(msg);
      return;
    }

    submitting.current = true;
    setBusy(true);
    let submitId = draftId;
    let submitVersion = version;
    try {
      if (!draftId || dirty) {
        const saved = await handleSaveDraft(true, true);
        if (!saved) return;
        submitId = saved.id; submitVersion = saved.version;
      }
      const result = await fetch(`${base}/drafts/${encodeURIComponent(submitId)}/submit`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: submitVersion, acknowledgeDuplicate: effectiveAcknowledge, quoteToken: quote.quoteToken }),
      }).then(readData<{ officialReference: string }>);
      setDirty(false);
      setNotice(`Booking ${result.officialReference} submitted.`);
      toast.success(translateUi("Booking {ref} submitted successfully.", { ref: result.officialReference }));
      onSubmitted?.(result.officialReference);
      if (!onSubmitted) onExit();
    } catch (cause) {
      const errorMsg = requestErrorMessage(cause, "");
      if (/duplicate/i.test(errorMsg)) {
        if (submitId) {
          void fetch(`${base}/drafts/${encodeURIComponent(submitId)}/duplicate-check`, { cache: "no-store" })
            .then(readData<readonly DuplicateWarning[]>)
            .then((rows) => {
              setDuplicateWarnings(rows);
              setDuplicateConfirmOpen(true);
            })
            .catch(() => {
              setDuplicateConfirmOpen(true);
            });
        } else {
          setDuplicateConfirmOpen(true);
        }
        return;
      }
      const res = reportFormError({
        error: cause,
        translate: translateUi,
        title: translateUi("Unable to submit booking"),
        openSection: (s) => setActiveSection(s),
        fieldRules: bookingFieldRules,
      });
      setError(res.rawMessage);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

    const serviceForm = useMemo(() => ({ productId: form.productId, serviceDate: form.serviceDate, departureLocalTime: form.departureLocalTime, guestLanguageCode: form.guestLanguageCode, adultCount: form.adultCount, childCount: form.childCount, infantCount: form.infantCount }), [form.productId, form.serviceDate, form.departureLocalTime, form.guestLanguageCode, form.adultCount, form.childCount, form.infantCount]);

  const quickDates = useMemo(() => {
    const formatIso = (d: Date) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const in2Days = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
    const in7Days = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    return [
      { label: "Tomorrow", date: formatIso(tomorrow) },
      { label: "+2 Days", date: formatIso(in2Days) },
      { label: "+7 Days", date: formatIso(in7Days) },
    ];
  }, []);

  const dateSection = useMemo(() => {
    const remainingSeats = availableSeats !== null ? Math.max(0, availableSeats - totalPax) : null;
    const isAtCapacity = availableSeats !== null && totalPax >= availableSeats;
    const isOverCapacity = availableSeats !== null && totalPax > availableSeats;

    const adjustToCapacity = (maxPax: number) => {
      if (maxPax <= 0) {
        setForm((curr) => ({
          ...curr,
          adultCount: 0,
          childCount: 0,
          infantCount: 0,
        }));
        setDirty(true);
        return;
      }
      const targetAdults = Math.max(1, Math.min(serviceForm.adultCount, maxPax));
      let remainingPax = maxPax - targetAdults;
      const targetChildren = Math.min(serviceForm.childCount, remainingPax);
      remainingPax -= targetChildren;
      const targetInfants = Math.min(serviceForm.infantCount, remainingPax);
      setForm((curr) => ({
        ...curr,
        adultCount: targetAdults,
        childCount: targetChildren,
        infantCount: targetInfants,
      }));
      setDirty(true);
    };

    return (
      <EditorSection title={translateUi("Date & travelers")} number={1} summary={dateSummary} summaryWhenClosed open={section === 0} onOpenChange={(open) => { if (open || hasDate && agesReady && languageReadyForDeparture) navigateToSection(open ? 0 : null); }}>
        <div className="space-y-4">
          {changeRequest && changeRequest.affectedSections.some(c => ["CONTEXT", "SERVICE"].includes(c)) && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                <AlertCircle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span><T source="Changes requested for date & participants" /></span>
              </div>
              {changeRequest.reason && (
                <p className="text-muted-foreground dark:text-amber-300/90 whitespace-pre-wrap">{changeRequest.reason}</p>
              )}
            </div>
          )}
          {mode === "platform" && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium" htmlFor="partner-picker"><T source="Partner agency *" /></label>
                        <Select
                          id="partner-picker"
                          className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          value={partnerId}
                          onChange={(e) => {
                            setPartnerId(e.target.value);
                            setDirty(true);
                          }}
                          disabled={Boolean(draftId) || busy}
                        >
                          <option value=""><T source={"Select a partner agency…"} /></option>
                          {partners
                            .filter((p) => p.status === "ACTIVE" || p.id === partnerId)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.displayName || p.legalName}
                              </option>
                            ))}
                        </Select>
                        {draftId && (
                          <p className="text-[11px] text-muted-foreground"><T source={"Partner company is locked once the draft is created."} /></p>
                        )}
                      </div>
                    )}

                    {mode === "platform" && !initialProductId && (
                    <div
                      data-tour-picker
                      id="product-picker"
                      className="space-y-3 rounded-2xl border border-border/70 bg-card/60 p-3 shadow-2xs sm:p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 space-y-0.5">
                          <label htmlFor="tour-product-search" className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                            <Compass className="size-4 text-primary" />
                            <T source={"Tour Product *"} />
                          </label>
                          <p className="text-[11px] text-muted-foreground"><T source={"Choose the tour for this reservation."} /></p>
                        </div>
                        <span
                          aria-live="polite"
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                        >
                          <Tag className="size-3" />
                          {loadingProducts
                            ? <T source={"Loading…"} />
                            : <T source={"{count} matching tours"} values={{ count: productTotal }} />}
                        </span>
                      </div>

                      <div className="relative">
                        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <SearchInput
                          id="tour-product-search"
                          value={productSearch}
                          onValueChange={setProductSearch}
                          placeholder={translateUi("Filter products…")}
                          aria-label={translateUi("Filter products…")}
                          autoComplete="off"
                          maxLength={100}
                          className="h-10 bg-background ps-9 pe-9 text-sm"
                        />
                        {productSearch && (
                          <button
                            type="button"
                            onClick={() => setProductSearch("")}
                            aria-label={translateUi("Clear search")}
                            className="absolute end-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>

                      {selectedProduct && (
                        <div data-selected-tour className="flex items-center gap-3 rounded-xl border border-primary/25 bg-primary/[0.06] px-3 py-2.5">
                          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                            <Check className="size-4" strokeWidth={3} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-primary"><T source={"Selected"} /></p>
                            <p title={translateUi(selectedProduct.name)} className="truncate text-sm font-semibold text-foreground">{translateUi(selectedProduct.name)}</p>
                            {(selectedProduct.code || selectedProduct.bookingUnit) && (
                              <p className="truncate text-[11px] text-muted-foreground">
                                {selectedProduct.code}
                                {selectedProduct.code && selectedProduct.bookingUnit ? " · " : null}
                                {selectedProduct.bookingUnit ? localizedCode(selectedProduct.bookingUnit, translateUi) : null}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      <div
                        ref={productListRef}
                        data-product-list
                        tabIndex={0}
                        role="group"
                        aria-label={translateUi("Tour Product")}
                        aria-busy={loadingProducts || loadingMoreProducts}
                        className="rounded-xl border border-border/60 bg-muted/20 p-2 sm:max-h-80 sm:overflow-y-auto sm:overscroll-contain [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {loadingProducts ? (
                          <div className="grid gap-2 sm:grid-cols-2" aria-hidden="true">
                            {Array.from({ length: 6 }).map((_, index) => (
                              <div key={index} className="h-[4.25rem] animate-pulse rounded-xl border border-border/50 bg-muted/60" />
                            ))}
                          </div>
                        ) : productLoadError && products.length === 0 ? (
                          <div role="alert" className="flex min-h-40 flex-col items-center justify-center gap-2 p-6 text-center">
                            <AlertCircle className="size-5 text-destructive" />
                            <p className="text-sm font-semibold"><T source={"Unable to load products."} /></p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setProductRetry((value) => value + 1)}
                              className="mt-1"
                            >
                              <T source={"Retry"} />
                            </Button>
                          </div>
                        ) : products.length === 0 ? (
                          <div className="flex min-h-40 flex-col items-center justify-center gap-2 p-6 text-center">
                            <Compass className="size-5 text-muted-foreground" />
                            <p className="text-sm font-semibold">
                              {productSearch ? <T source="No products match these filters" /> : <T source="No products yet" />}
                            </p>
                            {productSearch && (
                              <button
                                type="button"
                                onClick={() => setProductSearch("")}
                                className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                              >
                                <T source={"Clear search"} />
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {products.map((prod) => {
                              const isSelected = serviceForm.productId === prod.id;
                              return (
                                <button
                                  key={prod.id}
                                  type="button"
                                  data-product-id={prod.id}
                                  aria-pressed={isSelected}
                                  onClick={() => {
                                    setSelectedProductRecord(prod);
                                    update("productId", prod.id);
                                  }}
                                  className={cn(
                                    "group flex min-h-[4.25rem] w-full items-center gap-3 rounded-xl border p-3 text-start transition-colors [contain-intrinsic-size:auto_4.25rem] [content-visibility:auto] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                                    isSelected
                                      ? "border-primary/60 bg-primary/[0.07] shadow-xs"
                                      : "border-border/70 bg-background hover:border-primary/30 hover:bg-muted/40",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "grid size-9 shrink-0 place-items-center rounded-lg border transition-colors",
                                      isSelected
                                        ? "border-primary/20 bg-primary text-primary-foreground"
                                        : "border-border/60 bg-muted/60 text-muted-foreground group-hover:bg-background",
                                    )}
                                  >
                                    <Tag className="size-4" />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span title={translateUi(prod.name)} className="block truncate text-sm font-semibold text-foreground">
                                      {translateUi(prod.name)}
                                    </span>
                                    {(prod.code || prod.bookingUnit) && (
                                      <span className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                                        {prod.code && <span className="font-mono">{prod.code}</span>}
                                        {prod.code && prod.bookingUnit && <span aria-hidden="true">·</span>}
                                        {prod.bookingUnit && <span>{localizedCode(prod.bookingUnit, translateUi)}</span>}
                                      </span>
                                    )}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className={cn(
                                      "grid size-5 shrink-0 place-items-center rounded-full border transition-colors",
                                      isSelected
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-border/70 text-transparent group-hover:border-primary/40",
                                    )}
                                  >
                                    <Check className="size-3" strokeWidth={3} />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {loadingMoreProducts && (
                          <div role="status" className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
                            <LoaderCircle className="size-3.5 animate-spin" />
                            <T source={"Loading more results..."} />
                          </div>
                        )}

                        {productLoadError && products.length > 0 && !loadingMoreProducts && (
                          <div role="alert" className="flex flex-col items-center gap-2 py-3 text-center">
                            <p className="text-xs text-destructive"><T source={"Unable to load more tours."} /></p>
                            <Button type="button" variant="outline" size="sm" onClick={loadMoreProducts}>
                              <T source={"Retry"} />
                            </Button>
                          </div>
                        )}

                        {productNextCursor && !productLoadError && (
                          <div ref={productSentinelRef} className="h-px w-full" aria-hidden="true" />
                        )}

                        {!productNextCursor && !loadingProducts && products.length > 0 && !productLoadError && (
                          <div className="flex items-center justify-center gap-1.5 py-2 text-[11px] text-muted-foreground">
                            <CheckCircle2 className="size-3.5 text-primary" />
                            <T source={"All tours"} />
                          </div>
                        )}
                      </div>
                    </div>
                    )}
                    <div className="space-y-4">
                      {/* Date & Departure Scheduling Card */}
                      <div className="rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs">
                        {/* Quick Date Chips */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="service-date">
                                <Calendar className="size-3.5 text-primary" />
                                <span><T source="Tour date *" /></span>
                              </label>
                              {schedule && (
                                <span
                                  className={[
                                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-all",
                                    schedule.capacityState === "AVAILABLE"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                                      : schedule.capacityState === "FEW_LEFT"
                                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20"
                                        : "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/20",
                                  ].join(" ")}
                                >
                                  <span className="size-1.5 rounded-full bg-current" />
                                  {translateUi(capacityLabels[schedule.capacityState])}
                                  {schedule.remaining !== undefined && schedule.remaining !== null && (
                                    <span className="opacity-80 font-normal">({schedule.remaining} <T source="left" />)</span>
                                  )}
                                </span>
                              )}
                            </div>

                            {/* Quick Date Selectors: Tomorrow, +2 Days, +7 Days */}
                            <div className="flex items-center gap-1.5">
                              {quickDates.map((qd) => {
                                const isSelected = serviceForm.serviceDate === qd.date;
                                const isAllowed = !bookingDates.allowed || bookingDates.allowed(qd.date);
                                return (
                                  <button
                                    key={qd.date}
                                    type="button"
                                    disabled={!isAllowed || busy}
                                    onClick={() => update("serviceDate", qd.date)}
                                    className={cn(
                                      "px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer border shadow-2xs",
                                      isSelected
                                        ? "fp-selected-control border-primary shadow-xs"
                                        : isAllowed
                                          ? "bg-background hover:bg-muted text-muted-foreground hover:text-foreground border-border/80"
                                          : "opacity-40 cursor-not-allowed bg-muted/40 text-muted-foreground border-border/40"
                                    )}
                                  >
                                    <T source={qd.label} />
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <Input
                            id="service-date"
                            data-booking-date
                            type="date"
                            value={serviceForm.serviceDate}
                            isDateAllowed={bookingDates.allowed}
                            dateUnavailableReason={(date) => translateUi(bookingDates.reason(date))}
                            onCalendarMonthChange={bookingDates.onMonthChange}
                            dateAvailabilityLoading={bookingDates.loading}
                            onChange={(e) => update("serviceDate", e.target.value)}
                            className="h-11 text-sm rounded-xl font-medium"
                            required
                          />
                          {bookingDates.error && <div role="alert" className="space-y-2 text-xs text-destructive"><p>{translateUi(bookingDates.error)}</p><Button type="button" variant="outline" onClick={bookingDates.retry}><T source="Retry available dates" /></Button></div>}
                          {bookingDates.selectedDay && !bookingDates.selectedDay.bookable && <p role="alert" className="text-xs text-destructive">{translateUi(bookingDates.selectedDay.reason)}</p>}
                          {!isDateClosedOrFull && schedule?.reasons && schedule.reasons.length > 0 && (
                            <p className="text-[11px] text-muted-foreground font-medium pt-0.5">
                              {schedule.reasons.map((reason) => localizedCode(reason, translateUi)).join(", ")}
                            </p>
                          )}
                        </div>

                        {/* Closed or Full Date Notice */}
                        {isDateClosedOrFull ? (
                          <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 space-y-2 transition-all">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 text-rose-800 dark:text-rose-200">
                                <DoorClosed className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                                <span className="text-xs font-bold truncate">
                                  {schedule?.capacityState === "FULL" ? (
                                    <T source="Date is fully booked" />
                                  ) : (
                                    <T source="Date is closed for bookings" />
                                  )}
                                </span>
                              </div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 shrink-0">
                                {schedule?.capacityState === "FULL" ? <T source="Full" /> : <T source="Closed" />}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground font-medium leading-snug">
                              {schedule?.reasons && schedule.reasons.length > 0
                                ? schedule.reasons.map((r) => localizedCode(r, translateUi)).join(", ")
                                : schedule?.capacityState === "FULL"
                                  ? <T source="All tour time slots on this date are fully booked. Please choose another date to continue." />
                                  : <T source="No tour time slots or services are available on this date. Please choose another date to continue." />}
                            </p>
                          </div>
                        ) : scheduleLoading ? (
                          <div id="departure-time" data-departure-picker tabIndex={-1} className="space-y-2 pt-2 border-t border-border/60 focus:outline-none">
                            <label htmlFor="departure-time-trigger" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                              <Clock className="size-3.5 text-primary" />
                              <span><T source="Tour Time Slot *" /></span>
                            </label>
                            <div role="status" className="flex h-11 w-full items-center gap-2.5 rounded-xl border border-dashed border-primary/30 bg-primary/[0.03] px-3.5 text-xs text-primary font-medium animate-pulse">
                              <LoaderCircle className="size-4 animate-spin text-primary shrink-0" />
                              <span><T source="Loading tour time slots…" /></span>
                            </div>
                          </div>
                        ) : (
                          /* Departure selection */
                          (schedule?.serviceMode === "SCHEDULED" || Boolean(schedule?.departures.length)) ? (
                          <div id="departure-time" data-departure-picker tabIndex={-1} className="space-y-2 pt-2 border-t border-border/60 focus:outline-none">
                            <div className="flex items-center justify-between">
                              <label htmlFor="departure-time-trigger" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                <Clock className="size-3.5 text-primary" />
                                <span><T source="Tour Time Slot *" /></span>
                              </label>
                              {serviceForm.departureLocalTime ? (
                                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                  <Check className="size-3.5" />
                                  <span><T source="Time slot selected" /></span>
                                </span>
                              ) : (
                                <span className="text-[11px] text-muted-foreground">
                                  <T source="Select tour time slot" />
                                </span>
                              )}
                            </div>
                            {schedule && schedule.departures.length > 0 ? (
                              <div ref={departureMenuRef} className="relative">
                                <button
                                  type="button"
                                  id="departure-time-trigger"
                                  role="combobox"
                                  aria-haspopup="listbox"
                                  aria-expanded={departureMenuOpen}
                                  disabled={busy}
                                  onClick={() => setDepartureMenuOpen((prev) => !prev)}
                                  className={[
                                    "flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer text-start",
                                    departureMenuOpen
                                      ? "border-primary ring-2 ring-primary/20 bg-card shadow-xs"
                                      : serviceForm.departureLocalTime
                                        ? "border-primary/50 bg-primary/5 hover:bg-primary/10 text-foreground"
                                        : "border-input bg-card/60 hover:bg-card hover:border-border text-muted-foreground",
                                  ].join(" ")}
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <div className={`grid size-7 shrink-0 place-items-center rounded-lg ${serviceForm.departureLocalTime ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>
                                      <Clock className="size-3.5" />
                                    </div>
                                    {(() => {
                                      const selectedDep = schedule.departures.find((d) => d.localTime === serviceForm.departureLocalTime);
                                      const selectedAssignments = languageAssignments.filter((a) => a.departureLocalTime === serviceForm.departureLocalTime);
                                      if (selectedDep) {
                                        return (
                                          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5 min-w-0">
                                            <div className="flex items-center gap-2">
                                              <span className="font-bold text-foreground text-sm tracking-tight">{selectedDep.localTime}</span>
                                              <span
                                                className={cn(
                                                  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                                                  selectedDep.capacityState === "AVAILABLE"
                                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                    : selectedDep.capacityState === "FEW_LEFT"
                                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                                      : selectedDep.capacityState === "CLOSED"
                                                        ? "bg-slate-500/15 text-slate-700 dark:text-slate-300"
                                                        : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                                )}
                                              >
                                                <span className="size-1 rounded-full bg-current" />
                                                {translateUi(capacityLabels[selectedDep.capacityState])}
                                              </span>
                                              {selectedDep.remaining !== undefined && selectedDep.remaining !== null && (
                                                <span className="text-xs text-muted-foreground font-semibold tabular-nums">
                                                  ({remainingSeats !== null ? remainingSeats : selectedDep.remaining} <T source="left" />)
                                                </span>
                                              )}
                                            </div>
                                            {selectedAssignments.length > 0 ? (
                                              <span className="text-[11px] text-muted-foreground truncate flex items-center gap-1">
                                                <Compass className="size-3 text-primary shrink-0" />
                                                <span className="truncate">
                                                  <T source="Guide:" /> {selectedAssignments.map((a) => formatGuideBadge(a, locale)).join(", ")}
                                                </span>
                                              </span>
                                            ) : (
                                              <span className="text-[11px] text-muted-foreground/70 truncate flex items-center gap-1">
                                                <Compass className="size-3 opacity-40 shrink-0" />
                                                <span><T source="Guide included" /></span>
                                              </span>
                                            )}
                                          </div>
                                        );
                                      }
                                      if (serviceForm.departureLocalTime) {
                                        return <span className="font-bold text-foreground text-sm">{serviceForm.departureLocalTime}</span>;
                                      }
                                      return (
                                        <span className="text-sm text-muted-foreground">
                                          <T source="Select tour time slot" />
                                        </span>
                                      );
                                    })()}
                                  </div>
                                  <ChevronDown
                                    className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${departureMenuOpen ? "rotate-180 text-foreground" : ""}`}
                                  />
                                </button>

                                {departureMenuOpen && (
                                  <div
                                    role="listbox"
                                    aria-label={translateUi("Tour Time Slot")}
                                    className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-md space-y-1 animate-in fade-in-0 slide-in-from-top-1"
                                  >
                                    {(() => {
                                      const hasMorning = schedule.departures.some((d) => {
                                        const h = parseInt(d.localTime.split(":")[0] ?? "0", 10);
                                        return !isNaN(h) && h < 12;
                                      });
                                      const hasAfternoon = schedule.departures.some((d) => {
                                        const h = parseInt(d.localTime.split(":")[0] ?? "0", 10);
                                        return !isNaN(h) && h >= 12;
                                      });
                                      const showSections = hasMorning && hasAfternoon && schedule.departures.length >= 3;

                                      let lastSection = "";

                                      return schedule.departures.map((departure) => {
                                        const h = parseInt(departure.localTime.split(":")[0] ?? "0", 10);
                                        const currentSection = (!isNaN(h) && h < 12) ? "morning" : "afternoon";
                                        const shouldRenderHeader = showSections && currentSection !== lastSection;
                                        if (shouldRenderHeader) {
                                          lastSection = currentSection;
                                        }

                                        const isSelected = serviceForm.departureLocalTime === departure.localTime;
                                        const isFull = departure.capacityState === "FULL";
                                        const isClosed = departure.capacityState === "CLOSED";
                                        const isUnavailable = isFull || isClosed;
                                        const depAssignments = languageAssignments.filter((a) => a.departureLocalTime === departure.localTime);
                                        const hasGuide = depAssignments.length > 0;
                                        const isCapacityConstrained =
                                          departure.remaining !== undefined &&
                                          departure.remaining !== null &&
                                          totalPax > departure.remaining;

                                        return (
                                          <Fragment key={departure.localTime}>
                                            {shouldRenderHeader && (
                                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 flex items-center gap-1.5 border-b border-border/40 select-none pt-2 first:pt-1">
                                                <span className="size-1 rounded-full bg-muted-foreground/50" />
                                                <span>
                                                  {currentSection === "morning" ? (
                                                    <T source="Morning" />
                                                  ) : (
                                                    <T source="Afternoon & Evening" />
                                                  )}
                                                </span>
                                              </div>
                                            )}
                                            <button
                                              type="button"
                                              role="option"
                                              data-value={departure.localTime}
                                              aria-selected={isSelected}
                                              disabled={isUnavailable || busy}
                                              onClick={() => {
                                                update("departureLocalTime", departure.localTime);
                                                setDepartureMenuOpen(false);
                                                if (departure.remaining !== undefined && departure.remaining !== null && totalPax > departure.remaining) {
                                                  adjustToCapacity(departure.remaining);
                                                }
                                              }}
                                              className={cn(
                                                "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start transition-all cursor-pointer text-xs",
                                                isSelected
                                                  ? "bg-primary/10 text-primary font-medium border border-primary/25 shadow-2xs"
                                                  : isUnavailable
                                                    ? "opacity-50 cursor-not-allowed bg-muted/20 text-muted-foreground"
                                                    : "hover:bg-muted/60 text-foreground"
                                              )}
                                            >
                                              <div className="min-w-0 flex-1 space-y-0.5">
                                                {/* Top row: Time + Capacity pill + Remaining */}
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className={cn("font-bold text-sm tracking-tight", isSelected ? "text-primary" : isUnavailable ? "line-through text-muted-foreground" : "text-foreground")}>
                                                    {departure.localTime}
                                                  </span>
                                                  <span data-slot="tab-badge"
                                                    className={cn(
                                                      "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                                                      departure.capacityState === "AVAILABLE"
                                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                        : departure.capacityState === "FEW_LEFT"
                                                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                                          : departure.capacityState === "CLOSED"
                                                            ? "bg-slate-500/15 text-slate-700 dark:text-slate-300"
                                                            : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                                    )}
                                                  >
                                                    <span className="size-1 rounded-full bg-current" />
                                                    {translateUi(capacityLabels[departure.capacityState])}
                                                  </span>
                                                  {departure.remaining !== undefined && departure.remaining !== null && !isUnavailable && (
                                                    <span className="text-[11px] text-muted-foreground font-medium">
                                                      ({departure.remaining} <T source="left" />)
                                                    </span>
                                                  )}
                                                </div>

                                                {/* Bottom row: Guide info & Pax warning */}
                                                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                                  {hasGuide ? (
                                                    <span className="truncate flex items-center gap-1">
                                                      <Compass className="size-3 text-primary/70 shrink-0" />
                                                      <span className="truncate">
                                                        <T source="Guide:" /> {depAssignments.map((a) => formatGuideBadge(a, locale)).join(", ")}
                                                      </span>
                                                    </span>
                                                  ) : (
                                                    <span className="text-muted-foreground/60 flex items-center gap-1">
                                                      <Compass className="size-3 opacity-30 shrink-0" />
                                                      <span><T source="Guide included" /></span>
                                                    </span>
                                                  )}

                                                  {isCapacityConstrained && !isUnavailable && (
                                                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold shrink-0">
                                                      <T source="Party size exceeds spots" />
                                                    </span>
                                                  )}
                                                </div>
                                              </div>

                                              {/* Right side status indicator */}
                                              {isSelected ? (
                                                <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground shrink-0">
                                                  <Check className="size-3 stroke-[3]" />
                                                </span>
                                              ) : isFull ? (
                                                <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0">
                                                  <T source="Full" />
                                                </span>
                                              ) : isClosed ? (
                                                <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0">
                                                  <T source="Closed" />
                                                </span>
                                              ) : null}
                                            </button>
                                          </Fragment>
                                        );
                                      });
                                    })()}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                {serviceForm.serviceDate
                                  ? schedule?.serviceMode === "SCHEDULED" ? <T source="No bookable tour time slots for this date." /> :
                                    <T source="Date-only service (no specific tour time slot required)." />
                                  : <T source="Select a service date above to see available tour time slots." />}
                              </p>
                            )}
                          </div>
                        ) : null
                      )}

                        {/* Live Guide Status & Guest Language Section */}
                        {!isDateClosedOrFull && serviceForm.departureLocalTime && (!schedule?.departures.length || schedule.departures.some((d) => d.localTime === serviceForm.departureLocalTime)) ? (
                          (() => {
                            const currentAssignments = languageAssignments.filter((a) => a.departureLocalTime === serviceForm.departureLocalTime);
                            const hasGuideAtThisTime = currentAssignments.length > 0;
                            const otherTimeAssignments = languageAssignments.filter((a) => a.departureLocalTime !== serviceForm.departureLocalTime);
                            const otherTimesWithGuides = Array.from(
                              new Map(otherTimeAssignments.map((a) => [a.departureLocalTime, a])).values()
                            );

                            if (hasGuideAtThisTime) {
                              return (
                                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 sm:p-3.5 space-y-2 sm:space-y-3 transition-all">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                      <div className="grid size-6 sm:size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                        <Compass className="size-3.5 sm:size-4" />
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-foreground flex items-center gap-1.5 truncate">
                                          <span><T source="Live guide scheduled at {time}" values={{ time: serviceForm.departureLocalTime }} /></span>
                                        </p>
                                        <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate hidden sm:block">
                                          {currentAssignments.some((a) => !isSyntheticGuideName(a.guideName)) ? (
                                            <span>
                                              <T source="Assigned guide:" />{" "}
                                              <strong className="text-foreground">
                                                {currentAssignments
                                                  .filter((a) => !isSyntheticGuideName(a.guideName))
                                                  .map((a) => `${a.guideName!.trim()} (${uiDisplayNames([locale], { type: "language" }).of(a.languageCode) ?? a.languageCode})`)
                                                  .join(", ")}
                                              </strong>
                                            </span>
                                          ) : (
                                            <span><T source="Certified guide will accompany guests for this tour time slot." /></span>
                                          )}
                                        </p>
                                      </div>
                                    </div>
                                    <span className="inline-flex items-center gap-1 sm:gap-1.5 rounded-full bg-emerald-500/20 px-2 sm:px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                                      <StatusBeacon status="emerald" size="sm" ping />
                                      <Check className="size-2.5 sm:size-3 stroke-[2.5]" />
                                      <T source="Guide confirmed" />
                                    </span>
                                  </div>

                                  {/* Interactive Guest Language Selection */}
                                  <div className="pt-1.5 sm:pt-2 border-t border-emerald-500/20 space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <label htmlFor="guest-language-select" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                        <Languages className="size-3 text-primary" />
                                        <span><T source="Guest language *" /></span>
                                      </label>
                                      <span className="text-[11px] text-muted-foreground hidden sm:inline">
                                        <T source="Select tour commentary language" />
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      {currentAssignments.map((assignment) => {
                                        const langName = uiDisplayNames([locale], { type: "language" }).of(assignment.languageCode) ?? assignment.languageCode;
                                        const isSelected = serviceForm.guestLanguageCode === assignment.languageCode;
                                        return (
                                          <button
                                            key={assignment.languageCode}
                                            type="button"
                                            onClick={() => update("guestLanguageCode", assignment.languageCode)}
                                            className={[
                                              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer border",
                                              isSelected
                                                ? "bg-primary text-primary-foreground border-primary shadow-xs ring-2 ring-primary/20"
                                                : "bg-background/90 hover:bg-background border-border text-foreground hover:border-primary/40",
                                            ].join(" ")}
                                          >
                                            <span>{langName}</span>
                                            {!isSyntheticGuideName(assignment.guideName) && (
                                              <span className={`text-[10px] font-normal ${isSelected ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                                                ({assignment.guideName!.trim()})
                                              </span>
                                            )}
                                            {isSelected && <Check className="size-3 stroke-[3]" />}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    <select
                                      data-guest-language
                                      id="guest-language-select"
                                      className="sr-only"
                                      value={serviceForm.guestLanguageCode}
                                      onChange={(e) => update("guestLanguageCode", e.target.value)}
                                      aria-label={translateUi("Guest language")}
                                    >
                                      {currentAssignments.map((a) => (
                                        <option key={a.languageCode} value={a.languageCode}>
                                          {uiDisplayNames([locale], { type: "language" }).of(a.languageCode) ?? a.languageCode}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  {/* Other departure language options today */}
                                  {otherTimesWithGuides.length > 0 && (
                                    <div className="pt-2 border-t border-emerald-500/15 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                      <span><T source="Other languages today:" /></span>
                                      {otherTimesWithGuides.map((alt) => {
                                        const langName = uiDisplayNames([locale], { type: "language" }).of(alt.languageCode) ?? alt.languageCode;
                                        return (
                                          <button
                                            key={`${alt.departureLocalTime}-${alt.languageCode}`}
                                            type="button"
                                            onClick={() => {
                                              update("departureLocalTime", alt.departureLocalTime);
                                              update("guestLanguageCode", alt.languageCode);
                                              const targetDep = schedule?.departures.find((d) => d.localTime === alt.departureLocalTime);
                                              if (targetDep?.remaining !== undefined && targetDep?.remaining !== null && totalPax > targetDep.remaining) {
                                                adjustToCapacity(targetDep.remaining);
                                              }
                                            }}
                                            className="inline-flex items-center gap-1 rounded-md bg-background px-2 py-0.5 font-semibold text-foreground border border-border/80 hover:border-primary hover:text-primary transition-colors cursor-pointer"
                                          >
                                            <Clock className="size-2.5 text-primary" />
                                            <span>{alt.departureLocalTime}</span>
                                            <span className="text-muted-foreground">({langName})</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            // When NO guide is scheduled for this departure slot (reassuring operational dispatch):
                            return (
                              <div className="rounded-xl border border-border/70 bg-muted/20 p-2.5 sm:p-3 space-y-2 transition-all">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                                    <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary mt-0.5 sm:mt-0">
                                      <Compass className="size-3.5" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-bold text-foreground leading-tight">
                                        <T source="Guide Included" />
                                      </p>
                                      <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
                                        <T source="Assigned upon booking confirmation" />
                                      </p>
                                    </div>
                                  </div>
                                  <span className="inline-flex self-start sm:self-auto items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                    <Check className="size-2.5 stroke-[2.5]" />
                                    <T source="Included" />
                                  </span>
                                </div>

                                {/* 1-Click Alternative departures with live guides */}
                                {otherTimesWithGuides.length > 0 && (
                                  <div className="pt-2 border-t border-border/50 space-y-1.5">
                                    <p className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                      <Clock className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span><T source="Other departures with scheduled live guides today:" /></span>
                                    </p>
                                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                      {otherTimesWithGuides.map((alt) => {
                                        const langName = uiDisplayNames([locale], { type: "language" }).of(alt.languageCode) ?? alt.languageCode;
                                        return (
                                          <button
                                            key={`${alt.departureLocalTime}-${alt.languageCode}`}
                                            type="button"
                                            onClick={() => {
                                              update("departureLocalTime", alt.departureLocalTime);
                                              update("guestLanguageCode", alt.languageCode);
                                              const targetDep = schedule?.departures.find((d) => d.localTime === alt.departureLocalTime);
                                              if (targetDep?.remaining !== undefined && targetDep?.remaining !== null && totalPax > targetDep.remaining) {
                                                adjustToCapacity(targetDep.remaining);
                                              }
                                            }}
                                            className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg bg-background px-2.5 py-1 sm:px-3 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-foreground border border-border/70 hover:border-primary hover:bg-primary/5 transition-all cursor-pointer shadow-2xs"
                                          >
                                            <Clock className="size-2.5 sm:size-3 text-primary shrink-0" />
                                            <span>{alt.departureLocalTime}</span>
                                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">({langName}{!isSyntheticGuideName(alt.guideName) ? <T source={"- {value0}"} values={{ value0: (alt.guideName!.trim()) }} /> : ""})</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          !isDateClosedOrFull && schedule && schedule.departures.length > 0 ? (
                            <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 px-3.5 py-2 text-xs text-muted-foreground flex items-center gap-2">
                              <Compass className="size-3.5 text-muted-foreground/60 shrink-0" />
                              <span><T source="Select a tour time slot above to view guide availability and configure travelers." /></span>
                            </div>
                          ) : null
                        )}

                        {/* Hidden input for data-guest-language targeting */}
                        <input type="hidden" data-guest-language value={serviceForm.guestLanguageCode} readOnly />

                        {scheduleError && (
                        <div role="alert" className="rounded-xl bg-destructive/10 border border-destructive/20 p-3 text-xs text-destructive">
                            {translateUi(String(scheduleError ?? ""))}
                          </div>
                        )}
                      </div>

                      {/* Interactive Stepper Counters (Progressive Disclosure) */}
                      {showTravelers && (
                        <div className="space-y-4 animate-in fade-in-50 duration-300 slide-in-from-top-1">
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                <Users className="size-3.5 text-primary" />
                                <span><T source="Travelers & age bands *" /></span>
                              </span>
                              <div className="flex items-center gap-2">
                                {availableSeats !== null && (
                                  <span
                                    className={cn(
                                      "text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 transition-all shadow-2xs",
                                      isOverCapacity
                                        ? "bg-destructive/15 text-destructive border border-destructive/25 font-bold animate-pulse"
                                        : isAtCapacity
                                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-bold"
                                          : remainingSeats === 1
                                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-semibold"
                                            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-semibold"
                                    )}
                                  >
                                    <span className={cn(
                                      "size-1.5 rounded-full bg-current",
                                      remainingSeats !== null && remainingSeats > 0 && remainingSeats <= 2 ? "animate-pulse" : ""
                                    )} />
                                    {isOverCapacity ? (
                                      <T source="Exceeds capacity ({count} left)" values={{ count: availableSeats }} />
                                    ) : isAtCapacity ? (
                                      <T source="Max capacity reached ({count} left)" values={{ count: 0 }} />
                                    ) : remainingSeats === 1 ? (
                                      <T source="1 seat left" />
                                    ) : (
                                      <T source="{count} seats left" values={{ count: remainingSeats ?? availableSeats }} />
                                    )}
                                  </span>
                                )}
                                <span className="text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-2.5 py-1 rounded-full shadow-2xs">
                                  {totalPax === 1 ? (
                                    <T source="Total: 1 guest" />
                                  ) : (
                                    <T source="Total: {count} guests" values={{ count: totalPax }} />
                                  )}
                                </span>
                              </div>
                            </div>

                            {isOverCapacity && availableSeats !== null && (
                              <div
                                role="alert"
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive animate-in fade-in-50"
                              >
                                <div className="flex items-start gap-2">
                                  <AlertCircle className="size-4 shrink-0 mt-0.5 text-destructive" />
                                  <div>
                                    <p className="font-semibold">
                                      <T
                                        source="Selected tour time slot only has {count} seats left"
                                        values={{ count: availableSeats }}
                                      />
                                    </p>
                                    <p className="text-[11px] opacity-90">
                                      <T
                                        source="You currently have {total} travelers selected. Please reduce travelers to proceed."
                                        values={{ total: totalPax }}
                                      />
                                    </p>
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  className="h-7 text-xs font-semibold shrink-0 cursor-pointer"
                                  onClick={() => adjustToCapacity(availableSeats)}
                                >
                                  <T
                                    source="Adjust to {count} guests"
                                    values={{ count: availableSeats }}
                                  />
                                </Button>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              {/* Adults */}
                              <div
                                data-adult-count
                                className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                                  serviceForm.adultCount > 0 ? "border-primary/50 bg-primary/[0.04] shadow-xs ring-1 ring-primary/20" : "border-border bg-card hover:border-border/80"
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary shrink-0 transition-colors">
                                    <User className="size-4" />
                                  </span>
                                  <div className="space-y-0.5">
                                    <p className="text-sm font-semibold text-foreground"><T source="Adults" /></p>
                                    {ageBands.some((band) => band.code === "ADULT") ? (
                                      <p className="text-[11px] text-muted-foreground">{ageDescription("ADULT")}</p>
                                    ) : (
                                      <p className="text-[11px] text-muted-foreground"><T source="Age 13+" /></p>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    aria-label={translateUi("Decrease adults")}
                                    variant="outline"
                                    size="sm"
                                    className="size-8 p-0 rounded-lg hover:border-primary active:scale-90 transition-transform cursor-pointer"
                                    disabled={serviceForm.adultCount <= 0 || busy}
                                    onClick={() => update("adultCount", Math.max(0, serviceForm.adultCount - 1))}
                                  >
                                    <Minus className="size-3.5" />
                                  </Button>
                                  <span className="w-7 text-center font-bold text-base tabular-nums select-none">{serviceForm.adultCount}</span>
                                  <Button
                                    type="button"
                                    aria-label={translateUi("Increase adults")}
                                    variant="outline"
                                    size="sm"
                                    className="size-8 p-0 rounded-lg hover:border-primary active:scale-90 transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    disabled={busy || isAtCapacity}
                                    title={isAtCapacity && availableSeats !== null ? translateUi("Maximum capacity reached ({count} seats available)", { count: availableSeats }) : undefined}
                                    onClick={() => update("adultCount", serviceForm.adultCount + 1)}
                                  >
                                    <Plus className="size-3.5" />
                                  </Button>
                                </div>
                              </div>

                              {/* Children */}
                              <div
                                data-child-count
                                className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                                  serviceForm.childCount > 0 ? "border-amber-500/50 bg-amber-500/[0.04] shadow-xs ring-1 ring-amber-500/20" : "border-border bg-card hover:border-border/80"
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  <span className="grid size-9 place-items-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0 transition-colors">
                                    <Smile className="size-4" />
                                  </span>
                                  <div className="space-y-0.5">
                                    <p className="text-sm font-semibold text-foreground"><T source="Children" /></p>
                                    {ageBands.some((band) => band.code === "CHILD") ? (
                                      <p className="text-[11px] text-muted-foreground">{ageDescription("CHILD")}</p>
                                    ) : (
                                      <p className="text-[11px] text-muted-foreground"><T source="Age 2–12" /></p>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    aria-label={translateUi("Decrease children")}
                                    variant="outline"
                                    size="sm"
                                    className="size-8 p-0 rounded-lg hover:border-amber-500 active:scale-90 transition-transform cursor-pointer"
                                    disabled={serviceForm.childCount <= 0 || busy}
                                    onClick={() => update("childCount", Math.max(0, serviceForm.childCount - 1))}
                                  >
                                    <Minus className="size-3.5" />
                                  </Button>
                                  <span className="w-7 text-center font-bold text-base tabular-nums select-none">{serviceForm.childCount}</span>
                                  <Button
                                    type="button"
                                    aria-label={translateUi("Increase children")}
                                    variant="outline"
                                    size="sm"
                                    className="size-8 p-0 rounded-lg hover:border-amber-500 active:scale-90 transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    disabled={busy || isAtCapacity}
                                    title={isAtCapacity && availableSeats !== null ? translateUi("Maximum capacity reached ({count} seats available)", { count: availableSeats }) : undefined}
                                    onClick={() => update("childCount", serviceForm.childCount + 1)}
                                  >
                                    <Plus className="size-3.5" />
                                  </Button>
                                </div>
                              </div>

                              {/* Infants */}
                              <div
                                className={`flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                                  serviceForm.infantCount > 0 ? "border-indigo-500/50 bg-indigo-500/[0.04] shadow-xs ring-1 ring-indigo-500/20" : "border-border bg-card hover:border-border/80"
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  <span className="grid size-9 place-items-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0 transition-colors">
                                    <Baby className="size-4" />
                                  </span>
                                  <div className="space-y-0.5">
                                    <p className="text-sm font-semibold text-foreground"><T source="Infants" /></p>
                                    {ageBands.some((band) => band.code === "INFANT") ? (
                                      <p className="text-[11px] text-muted-foreground">{ageDescription("INFANT")}</p>
                                    ) : (
                                      <p className="text-[11px] text-muted-foreground"><T source="Under 2" /></p>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    aria-label={translateUi("Decrease infants")}
                                    variant="outline"
                                    size="sm"
                                    className="size-8 p-0 rounded-lg hover:border-indigo-500 active:scale-90 transition-transform cursor-pointer"
                                    disabled={serviceForm.infantCount <= 0 || busy}
                                    onClick={() => update("infantCount", Math.max(0, serviceForm.infantCount - 1))}
                                  >
                                    <Minus className="size-3.5" />
                                  </Button>
                                  <span className="w-7 text-center font-bold text-base tabular-nums select-none">{serviceForm.infantCount}</span>
                                  <Button
                                    type="button"
                                    aria-label={translateUi("Increase infants")}
                                    variant="outline"
                                    size="sm"
                                    className="size-8 p-0 rounded-lg hover:border-indigo-500 active:scale-90 transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    disabled={busy || isAtCapacity}
                                    title={isAtCapacity && availableSeats !== null ? translateUi("Maximum capacity reached ({count} seats available)", { count: availableSeats }) : undefined}
                                    onClick={() => update("infantCount", serviceForm.infantCount + 1)}
                                  >
                                    <Plus className="size-3.5" />
                                  </Button>
                                </div>
                              </div>
                            </div>

                            {isAtCapacity && !isOverCapacity && availableSeats !== null && (
                              <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1 font-medium">
                                <Info className="size-3.5 shrink-0" />
                                <span>
                                  <T source="Maximum capacity reached ({count} seats left for this tour time slot)." values={{ count: 0 }} />
                                </span>
                              </p>
                            )}
                          </div>

                          {ageBandError && <p role="alert" className="text-xs text-destructive">{translateUi(String(ageBandError ?? ""))}</p>}

                          <Button onClick={() => navigateToSection(1)} disabled={!hasDate || !agesReady || !languageReadyForDeparture || busy} className="flex w-full sm:ms-auto sm:w-fit gap-2">
                            <span><T source="Continue to guest details" /></span>
                            <ArrowRight className="size-4 rtl:rotate-180" />
                          </Button>
                        </div>
                      )}
                    </div>
        </div>
      </EditorSection>
    );
  }, [bookingDates, quickDates, translateUi, dateSummary, section, hasDate, agesReady, languageReadyForDeparture, navigateToSection, mode, partnerId, setPartnerId, setDirty, draftId, busy, partners, initialProductId, productSearch, setProductSearch, loadingProducts, loadingMoreProducts, productTotal, products, productNextCursor, productLoadError, loadMoreProducts, serviceForm, update, selectedProduct, schedule, isDateClosedOrFull, departureMenuRef, departureMenuOpen, setDepartureMenuOpen, languageAssignments, locale, guestLanguages, scheduleError, showTravelers, totalPax, availableSeats, ageBands, ageDescription, ageBandError]);

  const extrasForm = useMemo(() => ({ customerCollectionMode: form.customerCollectionMode, selectedOptionChoiceIds: form.selectedOptionChoiceIds, selectedOptionQuantities: form.selectedOptionQuantities, selectedOptionPassengerQuantities: form.selectedOptionPassengerQuantities, settlementCurrencyCode: form.settlementCurrencyCode, customerCurrencyCode: form.customerCurrencyCode, expectedFpCollectionAmount: form.expectedFpCollectionAmount, adultCount: form.adultCount, passengers: form.passengers, childCount: form.childCount, infantCount: form.infantCount }), [form.customerCollectionMode, form.selectedOptionChoiceIds, form.selectedOptionQuantities, form.selectedOptionPassengerQuantities, form.settlementCurrencyCode, form.customerCurrencyCode, form.expectedFpCollectionAmount, form.adultCount, form.passengers, form.childCount, form.infantCount]);

  const crossCurrencyPreview = useMemo(() => {
    if (extrasForm.customerCollectionMode !== "FOURTH_PIRAMIDA") return null;
    const amountNum = parseFloat(extrasForm.expectedFpCollectionAmount || "0");
    if (!Number.isFinite(amountNum) || amountNum <= 0) return null;
    const sourceCode = (extrasForm.customerCurrencyCode || "USD").trim().toUpperCase();
    const targetCode = (extrasForm.settlementCurrencyCode || "USD").trim().toUpperCase();
    if (sourceCode === targetCode) return null;

    const sourceUnits = sourceCode === "USD" ? 1 : parseFloat(currencies.find(c => c.code === sourceCode)?.unitsPerUsd || "0");
    const targetUnits = targetCode === "USD" ? 1 : parseFloat(currencies.find(c => c.code === targetCode)?.unitsPerUsd || "0");

    if (!sourceUnits || !targetUnits || isNaN(sourceUnits) || isNaN(targetUnits) || sourceUnits <= 0 || targetUnits <= 0) {
      return translateUi("Live rate unavailable (verified upon confirmation)");
    }

    const usd = amountNum / sourceUnits;
    const converted = usd * targetUnits;
    return `≈ ${converted.toFixed(2)} ${targetCode}`;
  }, [extrasForm.customerCollectionMode, extrasForm.expectedFpCollectionAmount, extrasForm.customerCurrencyCode, extrasForm.settlementCurrencyCode, currencies, translateUi]);



  return (
    <>
      <EditorDialog
    wide
    contentClassName="h-[min(90vh,calc(100dvh-2rem))]"
    title={
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 font-bold text-lg text-foreground break-words">
          {selectedProduct?.name ?? initialProductName ?? translateUi("New Reservation")}
        </span>
        {officialReference && (
          <Badge variant="outline" className="font-mono text-xs">
            {officialReference}
          </Badge>
        )}
        {draftApprovalStatus === "CHANGES_REQUESTED" && (
          <Badge variant="destructive" className="text-xs text-rose-800 dark:text-rose-200">
            {translateUi("Action Required")}
          </Badge>
        )}
      </div>
    }
    banner={<NegativeWalletWarning mode={mode} partnerId={partnerId} />}
    description={translateUi("Add your date and guests, then book.")}
    descriptionVisuallyHidden
    subNavigation={
      changeRequest ? (
        <BookingChangeRequestPanel
          request={changeRequest}
          onOpenSection={openRequestedSection}
          canOpenSection={(index) => index === 0 || (hasDate && agesReady && languageReadyForDeparture)}
        />
      ) : changeRequestLoading ? (
        <div className="flex items-center gap-2 p-2.5 text-xs text-muted-foreground rounded-xl border border-amber-500/20 bg-amber-500/5" aria-label={translateUi("Loading requested updates…")} role="status">
          <LoaderCircle className="size-3.5 animate-spin text-amber-600 shrink-0" />
          <span><T source="Loading requested updates…" /></span>
        </div>
      ) : changeRequestError ? (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-xs text-destructive">
          <p>{translateUi(changeRequestError)}</p>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setChangeRequestRetry((value) => value + 1)}>
            <T source="Retry review instructions" />
          </Button>
        </div>
      ) : null
    }
    onClose={onExit}
    dirty={dirty}
    busy={busy}
    footer={
      <div className="flex w-full flex-col gap-2.5">
        {duplicateWarnings.length > 0 && !acknowledgeDuplicate && (
          <div
            data-duplicate-warning-footer
            className="flex flex-wrap items-center justify-between gap-2 w-full p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-950 dark:text-amber-200 animate-in fade-in-50 duration-200"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="size-4 text-amber-600 shrink-0" />
              <span className="font-bold">
                <T source="Potential Duplicate Booking Detected" />
              </span>
              <button
                type="button"
                onClick={() => {
                  const targetSec = activeSection === 2 ? 2 : 1;
                  const targetSel = activeSection === 2 ? "#duplicate-warning-payment" : "#duplicate-warning-banner";
                  navigateToSection(targetSec);
                  setTimeout(() => {
                    highlightAndScrollToField(targetSel, { block: "center", focus: true });
                  }, 120);
                }}
                className="underline hover:text-amber-900 dark:hover:text-amber-100 font-bold cursor-pointer text-xs"
              >
                (<T source="Review" />)
              </button>
            </div>
            <label className="flex items-center gap-2 font-semibold cursor-pointer bg-background/90 px-2.5 py-1 rounded-lg border border-amber-500/40 hover:bg-muted text-xs select-none">
              <input
                type="checkbox"
                checked={acknowledgeDuplicate}
                onChange={(e) => setAcknowledgeDuplicate(e.target.checked)}
                className="size-3.5 rounded border-input text-amber-600 focus:ring-amber-500"
              />
              <span>
                <T source="I verified that this is an intentional repeat reservation and wish to proceed." />
              </span>
            </label>
          </div>
        )}
        <div className="flex w-full flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {quote ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-full border border-[#d4af37]/60 bg-[#d4af37]/15 px-4 py-2 text-foreground shadow-xs dark:bg-[#070c1a] dark:text-white dark:ring-1 dark:ring-[#d4af37]/50">
                  <DollarSign className="size-4 shrink-0 text-[#856313] dark:text-[#d4af37]" />
                  <span className="text-xs font-semibold text-muted-foreground dark:text-white/80"><T source="Tour total:" /></span>
                  <span className="text-sm font-black tabular-nums text-[#856313] dark:text-[#d4af37]">{quote.finalUsdAmount}{" "}<T source="USD" /></span>
                </div>
                {quote.settlementCurrencyCode !== "USD" && (
                  <span className="text-xs text-muted-foreground font-medium tabular-nums">
                    ({quote.settlementAmount} {quote.settlementCurrencyCode})
                  </span>
                )}
                {documentRequirementError && hasRequiredDocuments && !documentsReady && (
                  <span className="text-destructive font-semibold flex items-center gap-1.5 text-[11px] sm:ms-2 animate-in fade-in-50">
                    <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
                    <T source="Upload documents or choose Upload later to book" />
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {quotePending ? (
                  <>
                    <LoaderCircle className="size-3.5 animate-spin text-primary" />
                    <span><T source="Calculating your price…" /></span>
                  </>
                ) : quoteError ? (
                  <span className="text-destructive font-medium"><T source="Price unavailable. Please retry." /></span>
                ) : documentRequirementError && hasRequiredDocuments && !documentsReady ? (
                  <span className="text-destructive font-semibold flex items-center gap-1.5 text-xs animate-in fade-in-50">
                    <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
                    <T source="Upload documents or choose Upload later to book" />
                  </span>
                ) : (
                  <span className="text-muted-foreground"><T source="Complete date and travelers to calculate price." /></span>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button permission={draftId ? "bookings.edit" : "bookings.create"}
              type="button"
              variant="outline"
              onClick={() => void handleSaveDraft()}
              disabled={busy || loading || mode === "partner" && !form.productId || mode === "platform" && !partnerId}
              className="gap-1.5"
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
              <span>{translateUi(busy ? "Saving draft…" : "Save Draft")}</span>
            </Button>
            <Button permission="bookings.submit"
              onClick={() => void handleSubmitReservation()}
              disabled={busy || loading || !currencyReady || !optionsReady || !documentRulesReady || !quote || !collectionReady || mode === "partner" && !form.productId || mode === "platform" && !partnerId || (availableSeats !== null && totalPax > availableSeats)}
              className="gap-1.5 bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] font-bold shadow-xs border-0"
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4 text-[#0b1329]" />}
              <span>{translateUi(busy ? "Submitting reservation…" : draftApprovalStatus === "CHANGES_REQUESTED" ? "Resubmit Reservation" : "Book now")}</span>
            </Button>
          </div>
        </div>
      </div>
    }
  >
    {loading ? (
      <div className="space-y-4 py-2" aria-label={translateUi("Loading reservation details…")} role="status">
        <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-48 rounded-md" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
          </div>
        </div>
        <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3">
          <Skeleton className="h-5 w-36 rounded-md" />
          <div className="grid sm:grid-cols-2 gap-3">
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
          </div>
          <Skeleton className="h-14 rounded-xl" />
        </div>
        <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-32 rounded-md" />
            <Skeleton className="h-6 w-24 rounded-lg" />
          </div>
          <Skeleton className="h-3 w-48 rounded-md" />
        </div>
      </div>
    ) : mode === "partner" && !form.productId ? <div className="space-y-4 py-4">
      <p className="text-sm text-muted-foreground"><T source="Choose a tour from Tours & Experiences to start a reservation." /></p>
      <Button asChild><Link href="/partner/products" onClick={onExit}><T source="Browse tours" /><ArrowRight className="size-4" /></Link></Button>
    </div> : <div data-booking-editor className="space-y-4">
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
                <T source="Processing reservation…" />
              </p>
              <p className="text-[11px] text-muted-foreground">
                <T source="Submitting details, validating allocations and reserving seats…" />
              </p>
            </div>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-primary px-2.5 py-1 rounded-full bg-primary/10 border border-primary/20">
            <T source="In progress" />
          </span>
        </div>
      )}

      {notice && <div role="status" className="rounded-xl bg-emerald-500/10 p-3 text-sm">{translateUi(notice)}</div>}

      {/* Sleek 3-Step Progress Indicator */}
      <nav aria-label={translateUi("Booking steps")} className="hidden sm:grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-muted/40 border border-border/60 text-xs">
        {/* Step 1 */}
        <button
          type="button"
          onClick={() => navigateToSection(0)}
          className={cn(
            "flex items-center justify-center sm:justify-start gap-2 px-3 py-2 rounded-xl font-medium transition-all text-start cursor-pointer active:scale-98",
            section === 0
              ? "bg-card text-foreground font-bold shadow-xs border border-border/80 ring-1 ring-primary/20"
              : hasDate && agesReady && languageReadyForDeparture
                ? "text-emerald-700 dark:text-emerald-300 hover:bg-card/60"
                : "text-muted-foreground hover:text-foreground hover:bg-card/40"
          )}
        >
          <span className={cn(
            "grid size-5 place-items-center rounded-full text-[11px] font-bold shrink-0 transition-colors",
            section === 0
              ? "bg-primary text-primary-foreground"
              : hasDate && agesReady && languageReadyForDeparture
                ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                : "bg-muted text-muted-foreground"
          )}>
            {hasDate && agesReady && languageReadyForDeparture && section !== 0 ? <Check className="size-3 stroke-[3]" /> : "1"}
          </span>
          <span className="truncate hidden sm:inline"><T source="Date & travelers" /></span>
        </button>

        {/* Step 2 */}
        <button
          type="button"
          disabled={!hasDate || !agesReady || !languageReadyForDeparture}
          onClick={() => navigateToSection(1)}
          className={cn(
            "flex items-center justify-center sm:justify-start gap-2 px-3 py-2 rounded-xl font-medium transition-all text-start active:scale-98",
            section === 1
              ? "bg-card text-foreground font-bold shadow-xs border border-border/80 ring-1 ring-primary/20"
              : hasContact
                ? "text-emerald-700 dark:text-emerald-300 hover:bg-card/60 cursor-pointer"
                : (!hasDate || !agesReady || !languageReadyForDeparture)
                  ? "text-muted-foreground/40 cursor-not-allowed"
                  : "text-muted-foreground hover:text-foreground hover:bg-card/40 cursor-pointer"
          )}
        >
          <span className={cn(
            "grid size-5 place-items-center rounded-full text-[11px] font-bold shrink-0 transition-colors",
            section === 1
              ? "bg-primary text-primary-foreground"
              : hasContact && section !== 1
                ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                : "bg-muted text-muted-foreground"
          )}>
            {hasContact && section !== 1 ? <Check className="size-3 stroke-[3]" /> : "2"}
          </span>
          <span className="truncate hidden sm:inline"><T source="Guest details & pickup" /></span>
        </button>

        {/* Step 3 */}
        <button
          type="button"
          disabled={!hasDate || !agesReady || !languageReadyForDeparture}
          onClick={() => navigateToSection(2)}
          className={cn(
            "flex items-center justify-center sm:justify-start gap-2 px-3 py-2 rounded-xl font-medium transition-all text-start active:scale-98",
            section === 2
              ? "bg-card text-foreground font-bold shadow-xs border border-border/80 ring-1 ring-primary/20"
              : optionsReady && quote
                ? "text-emerald-700 dark:text-emerald-300 hover:bg-card/60 cursor-pointer"
                : (!hasDate || !agesReady || !languageReadyForDeparture)
                  ? "text-muted-foreground/40 cursor-not-allowed"
                  : "text-muted-foreground hover:text-foreground hover:bg-card/40 cursor-pointer"
          )}
        >
          <span className={cn(
            "grid size-5 place-items-center rounded-full text-[11px] font-bold shrink-0 transition-colors",
            section === 2
              ? "bg-primary text-primary-foreground"
              : optionsReady && quote && section !== 2
                ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                : "bg-muted text-muted-foreground"
          )}>
            {optionsReady && quote && section !== 2 ? <Check className="size-3 stroke-[3]" /> : "3"}
          </span>
          <span className="truncate hidden sm:inline"><T source="Extras & payment" /></span>
        </button>
      </nav>

      {dateSection}
      <EditorSection title={translateUi("Guest details & pickup")} number={2} summary={form.leadGuestName ? translateUi("{value0}{value1}", { value0: String(form.leadGuestName), value1: String(form.pickupHotelName ? ` · ${form.pickupHotelName}` : "") }) : translateUi("Lead guest, hotel and booking details")} summaryWhenClosed
        open={section === 1} onOpenChange={(open) => navigateToSection(open ? 1 : null)} disabled={!hasDate || !agesReady || !languageReadyForDeparture || busy} lockedReason={translateUi("Choose a date and guests first.")}>
        <div className="space-y-4">
          {changeRequest && changeRequest.affectedSections.some(c => ["GUESTS", "PICKUP"].includes(c)) && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                <AlertCircle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span><T source="Changes requested for guest & pickup details" /></span>
              </div>
              {changeRequest.reason && (
                <p className="text-muted-foreground dark:text-amber-300/90 whitespace-pre-wrap">{changeRequest.reason}</p>
              )}
            </div>
          )}
          {/* Primary Guest Contact Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <User className="size-4 text-primary" />
                <span><T source="Primary Guest Contact" /></span>
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="lead-name">
                  <User className="size-3.5 text-muted-foreground" />
                  <span><T source="Lead guest name *" /></span>
                </label>
                <Input
                  id="lead-name"
                  value={form.leadGuestName}
                  onChange={(e) => update("leadGuestName", e.target.value)}
                  placeholder={translateUi("e.g. John Doe")}
                  maxLength={200}
                  className="h-10 text-sm rounded-xl"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="lead-phone">
                  <Phone className="size-3.5 text-muted-foreground" />
                  <span><T source="WhatsApp with country code *" /></span>
                </label>
                <WhatsAppInput id="lead-phone" required value={form.leadGuestPhone} onChange={(value) => update("leadGuestPhone", value)} disabled={busy} />
              </div>
            </div>
          </div>

          {duplicateError && <p role="alert" className="text-xs text-destructive">{translateUi(duplicateError)}</p>}

          {/* Duplicate Warning Banner */}
          {duplicateWarnings.length > 0 && (
            <div
              id="duplicate-warning-banner"
              data-duplicate-warning
              tabIndex={-1}
              className={cn(
                "rounded-xl border p-4 space-y-3 transition-all scroll-mt-28 scroll-mb-28",
                !acknowledgeDuplicate
                  ? "border-amber-500/50 bg-amber-500/10 shadow-xs ring-2 ring-amber-500/20"
                  : "border-emerald-500/40 bg-emerald-500/[0.06]"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-bold text-sm">
                  <AlertCircle className="size-4 text-amber-600 shrink-0" />
                  <span><T source={"Potential Duplicate Booking Detected"} /></span>
                </div>
                {acknowledgeDuplicate && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    <Check className="size-3" />
                    <span><T source="Valid" /></span>
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                <T source={"Our system found existing bookings with matching signals:"} />
              </p>
              <div className="space-y-1.5 text-xs">
                {duplicateWarnings.map((item) => (
                  <div
                    key={item.bookingId}
                    className="rounded-lg bg-background p-2.5 border border-border flex items-center justify-between gap-2"
                  >
                    <span className="font-mono font-bold text-foreground">
                      {item.officialReference ?? <T source={"Draft reference"} />}
                    </span>
                    <span className="text-muted-foreground text-[11px]">
                      <T source={"Signals:"} /> {item.matchedSignals.map((signal) => localizedCode(signal, translateUi)).join(", ")}
                    </span>
                  </div>
                ))}
              </div>
              <label
                htmlFor="duplicate-ack-checkbox"
                className={cn(
                  "flex items-start gap-2.5 text-xs font-semibold p-2.5 rounded-lg border transition-all cursor-pointer",
                  acknowledgeDuplicate
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200"
                    : "bg-background border-amber-500/40 text-foreground hover:bg-muted/60"
                )}
              >
                <input
                  type="checkbox"
                  id="duplicate-ack-checkbox"
                  checked={acknowledgeDuplicate}
                  onChange={(e) => setAcknowledgeDuplicate(e.target.checked)}
                  className="size-4 rounded border-input text-amber-600 focus:ring-amber-500 mt-0.5 shrink-0"
                />
                <span className="leading-snug select-none">
                  <T source={"I verified that this is an intentional repeat reservation and wish to proceed."} />
                </span>
              </label>
            </div>
          )}

          {/* Hotel Pickup & Logistics Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="size-4 text-primary" />
                <h4 className="text-sm font-semibold text-foreground">
                  <T source="Hotel & Pickup" />
                </h4>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {/* Hotel Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="pickup-hotel">
                  <Building2 className="size-3.5 text-muted-foreground" />
                  <span><T source="Hotel name *" /></span>
                </label>
                <Input
                  id="pickup-hotel"
                  value={form.pickupHotelName}
                  maxLength={200}
                  placeholder={translateUi("e.g. Steigenberger Hotel El Tahrir")}
                  onChange={(event) => update("pickupHotelName", event.target.value)}
                  className="h-10 text-sm rounded-xl"
                  required
                />
              </div>

              {/* Room Number with real-time validation */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between" htmlFor="room-no">
                  <span className="flex items-center gap-1.5">
                    <DoorClosed className="size-3.5 text-muted-foreground" />
                    <span><T source="Room number" /></span>
                  </span>
                  {form.roomNumber.trim() && !roomError && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                      <Check className="size-3" />
                      <T source="Valid" />
                    </span>
                  )}
                </label>
                <Input
                  id="room-no"
                  value={form.roomNumber}
                  maxLength={50}
                  placeholder={translateUi("e.g. 402, 12B, Villa 5")}
                  onChange={(event) => update("roomNumber", event.target.value)}
                  className={`h-10 text-sm font-mono rounded-xl ${roomError ? "border-destructive focus-visible:ring-destructive" : ""}`}
                />
                {roomError && (
                  <p className="text-[11px] font-medium text-destructive flex items-center gap-1">
                    <AlertCircle className="size-3 shrink-0" />
                    <span>{translateUi(roomError)}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Modern Booking Tags directly under hotel and room */}
            <div className="pt-2">
              <BookingTagsPicker
                mode={mode}
                notes={form.notes}
                notesInputId="notes"
                onNotesChange={(value) => update("notes", value)}
                ids={form.tagIds}
                custom={form.customTags}
                disabled={busy}
                onChange={(ids, custom) => {
                  update("tagIds", ids);
                  update("customTags", custom);
                }}
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <Button
              type="button"
              onClick={() => navigateToSection(2)}
              disabled={!hasDate || !agesReady || !languageReadyForDeparture || Boolean(roomError) || busy}
              className="flex w-full sm:ms-auto sm:w-fit gap-2"
            >
              <span><T source="Continue to extras & payment" /></span>
              <ArrowRight className="size-4 rtl:rotate-180" />
            </Button>
            {!hasContact && (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Info className="size-3.5 text-muted-foreground shrink-0" />
                <span>
                  <T source="You can preview and configure extras now. Lead guest contact will be validated before booking." />
                </span>
              </p>
            )}
          </div>
        </div>
      </EditorSection>

      <EditorSection
        title={translateUi("Extras & payment")}
        number={3}
        summary={translateUi(extrasForm.customerCollectionMode === "PARTNER" ? "Customer collected by Partner" : "Customer collected by Fourth Piramida")}
        summaryWhenClosed
        open={section === 2}
        onOpenChange={(open) => navigateToSection(open ? 2 : null)}
        disabled={!hasDate || !agesReady || !languageReadyForDeparture || busy}
        lockedReason={translateUi("Choose a date and travelers first.")}
      >
        <div className="space-y-4">
          {changeRequest && changeRequest.affectedSections.some(c => ["OPTIONS", "DOCUMENTS", "COMMERCIAL"].includes(c)) && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                <AlertCircle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span><T source="Changes requested for documents & extras" /></span>
              </div>
              {changeRequest.reason && (
                <p className="text-muted-foreground dark:text-amber-300/90 whitespace-pre-wrap">{changeRequest.reason}</p>
              )}
            </div>
          )}
          {/* Sub-Card A: Tour Add-ons & Extras */}
          {(optionsLoading || optionError || optionGroups.length > 0) && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Sparkles className="size-4 text-primary" />
                  <T source="Tour Add-ons & Extras" />
                </span>
                <span className="rounded-full bg-muted border border-border/60 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  <T source="Optional" />
                </span>
              </div>

              {optionError && (
                <div role="alert" className="rounded-xl bg-destructive/10 border border-destructive/20 p-3 text-xs text-destructive">
                  {translateUi(String(optionError ?? ""))}
                </div>
              )}

              {optionsLoading && (
                <div className="space-y-2 py-1" aria-label={translateUi("Loading extra services…")} role="status">
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                </div>
              )}

              {optionError && <Button type="button" variant="outline" onClick={() => setOptionsRetry(v => v + 1)}><T source="Reload extra services" /></Button>}

              {optionGroups.filter(group => group.choices.some(choice => !choice.extraPricingUnit)).length > 0 && (
                <div className="space-y-4">
                  {optionGroups.filter(group => group.choices.some(choice => !choice.extraPricingUnit)).map((group) => {
                    return (
                      <div
                        data-option-group
                        key={group.id}
                        className="rounded-xl border border-border/80 bg-background/60 p-4 space-y-3 shadow-2xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-foreground flex items-center gap-2">
                            <span>{translateUi(group.label)}</span>
                            {group.isRequired ? (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-[#735914] dark:text-primary"><T source={"Required"} /></span>
                            ) : (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"><T source={"Optional"} /></span>
                            )}
                          </span>

                          {!group.isRequired && group.selectionMode === "SINGLE" && (
                            <button
                              type="button"
                              onClick={() => {
                                setForm((curr) => ({
                                  ...curr,
                                  selectedOptionChoiceIds: curr.selectedOptionChoiceIds.filter(
                                    (id) => !group.choices.some((c) => c.id === id),
                                  ),
                                }));
                                setDirty(true);
                              }}
                              className="text-[11px] text-muted-foreground hover:text-foreground underline"
                            ><T source={"No selection"} /></button>
                          )}
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {group.choices.filter(choice => !choice.extraPricingUnit).map((choice) => {
                            const isChecked = extrasForm.selectedOptionChoiceIds.includes(choice.id);

                            return (
                              <button
                                key={choice.id}
                                type="button"
                                onClick={() => toggleOption(group, choice.id)}
                                className={[
                                  "flex items-start gap-3 rounded-xl border p-3.5 text-start transition cursor-pointer",
                                  isChecked
                                    ? "border-primary bg-primary/10 text-[#735914] dark:text-primary ring-2 ring-primary/20 shadow-2xs"
                                    : "border-border bg-card hover:bg-muted/40 text-foreground",
                                ].join(" ")}
                              >
                                <span
                                  className={[
                                    "grid size-5 place-items-center rounded border shrink-0 mt-0.5 transition-colors",
                                    group.selectionMode === "SINGLE" ? "rounded-full" : "rounded-md",
                                    isChecked
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-input bg-background",
                                  ].join(" ")}
                                >
                                  {isChecked && <Check className="size-3 stroke-[3]" />}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold leading-snug">{translateUi(choice.label)}</p>
                                  <p className="text-[11px] mt-1">
                                    {choice.isIncluded ? (
                                      <span className="inline-flex items-center rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300 font-semibold"><T source={"Included in tour"} /></span>
                                    ) : (
                                      <span className="font-medium text-muted-foreground">
                                        {choice.prices
                                          .map((p) => `+${p.amount} USD / ${localizedCode(p.unit, translateUi)}`)
                                          .join(" + ")}
                                      </span>
                                    )}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <ExtraServiceSelection
                hideHeader
                choices={optionGroups.flatMap(group => group.choices.filter(choice => Boolean(choice.extraPricingUnit)))}
                selectedIds={extrasForm.selectedOptionChoiceIds}
                quantities={extrasForm.selectedOptionQuantities}
                passengerQuantities={extrasForm.selectedOptionPassengerQuantities}
                counts={extrasForm}
                disabled={busy}
                lines={quote?.lines ?? []}
                onChange={(ids, quantities, participants) => {
                  setForm(v => ({ ...v, selectedOptionChoiceIds: ids, selectedOptionQuantities: quantities, selectedOptionPassengerQuantities: participants }));
                  setDirty(true);
                }}
              />
            </div>
          )}
          {(documentsLoading || documentError || applicableDocumentRequirements.length > 0 || changeRequest?.affectedSections.includes("DOCUMENTS")) && (
            <div
              data-booking-documents
              className={cn(
                "rounded-xl border bg-card p-4 space-y-4 shadow-2xs transition-all",
                documentRequirementError && hasRequiredDocuments && !documentsReady
                  ? "border-destructive ring-2 ring-destructive/40 shadow-md"
                  : "border-border"
              )}
            >
              {changeRequest && changeRequest.affectedSections.includes("DOCUMENTS") && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                    <AlertCircle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span><T source="Changes requested for documents" /></span>
                  </div>
                  {changeRequest.reason && (
                    <p className="text-muted-foreground dark:text-amber-300/90 whitespace-pre-wrap">{changeRequest.reason}</p>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/60">
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <FileText className="size-4 text-primary" />
                  <T source="Guest Documents & Clearance" />
                </span>
                <div className="flex items-center gap-2">
                  {hasRequiredDocuments && (
                    uploadLater ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <Check className="size-3 text-emerald-600" />
                        <T source="Upload later active" />
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        <Clock className="size-3 text-amber-600" />
                        <T source="Required 12h prior" />
                      </span>
                    )
                  )}
                </div>
              </div>
              <div className="space-y-4">
                {documentRequirementError && hasRequiredDocuments && !documentsReady && (
                  <div role="alert" className="p-3.5 rounded-xl border border-destructive/40 bg-destructive/10 text-xs space-y-1.5 text-destructive animate-in fade-in-50 duration-200">
                    <div className="flex items-center gap-2 font-bold text-destructive">
                      <AlertTriangle className="size-4 shrink-0 text-destructive" />
                      <span><T source="Action required to book: Upload document or choose Upload later" /></span>
                    </div>
                    <p className="text-[11px] text-destructive/90 leading-relaxed font-medium">
                      <T source="This tour requires guest travel documentation. You must either choose and upload the file now, or click 'Upload later (due 12h prior)' below to confirm this booking." />
                    </p>
                  </div>
                )}
                {hasRequiredDocuments && !uploadLater && (
                  <div className="p-3 rounded-xl border border-amber-500/25 bg-amber-500/10 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-amber-950 dark:text-amber-200">
                      <Clock className="size-3.5 text-amber-600 shrink-0" />
                      <span><T source="Required at least 12 hours before departure" /></span>
                    </div>
                    <p className="text-[11px] text-muted-foreground dark:text-amber-300/90 leading-relaxed">
                      <T source="You may upload guest documentation now or select 'Upload later' below to submit them before the 12h deadline." />
                    </p>
                  </div>
                )}

                {hasRequiredDocuments && uploadLater && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/10 p-4 space-y-3 shadow-2xs transition-all">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-3">
                        <div className="size-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
                          <CheckCircle2 className="size-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-xs font-bold text-foreground">
                              <T source="Document upload skipped for now" />
                            </h4>
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <Check className="size-3" />
                              <T source="Upload later active" />
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            <T source="Required documents can be uploaded anytime from the booking details page before the 12h deadline." />
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadLater(false);
                          setDocumentRequirementError(false);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background hover:bg-muted px-3 py-1.5 text-xs font-medium text-foreground transition-colors shadow-2xs shrink-0 cursor-pointer self-start sm:self-auto"
                      >
                        <UploadCloud className="size-3.5 text-primary" />
                        <T source="Upload documents now" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-4">
                  {documentError && (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-destructive/10 border border-destructive/20 p-3 text-xs text-destructive">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <AlertTriangle className="size-4 shrink-0 text-destructive" />
                        <span className="break-words">{translateUi(String(documentError ?? ""))}</span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={documentsLoading}
                        onClick={() => setDocumentRetryKey((k) => k + 1)}
                        className="h-7.5 px-2.5 text-xs font-semibold gap-1.5 shrink-0 border-destructive/30 text-destructive hover:bg-destructive/10"
                      >
                        <RefreshCw className={cn("size-3", documentsLoading && "animate-spin")} />
                        <T source="Retry" />
                      </Button>
                    </div>
                  )}
                  {!uploadLater && (
                    <Can permission="bookings.documents">
                      <BookingDocumentPanel
                        onUploadStateChange={setDocumentUploadState}
                        onUploadLater={() => {
                          setUploadLater(true);
                          setDocumentRequirementError(false);
                        }}
                        hasRequirementError={documentRequirementError && hasRequiredDocuments && !documentsReady}
                        canEdit={!busy}
                        refreshKey={version}
                        base={base}
                        draftId={draftId}
                        onEnsureDraft={async () => {
                          const res = await handleSaveDraft(false, true);
                          return res?.id ?? null;
                        }}
                        requirements={applicableDocumentRequirements}
                        passengerCount={totalPax}
                        passengerSlots={[
                          ...Array.from({ length: extrasForm.adultCount }, (_, index) => ({ ordinal: index, type: "ADULT" as const, typeIndex: index + 1, label: "", name: extrasForm.passengers.find((item) => item.ordinal === index)?.name })),
                          ...Array.from({ length: extrasForm.childCount }, (_, index) => ({ ordinal: extrasForm.adultCount + index, type: "CHILD" as const, typeIndex: index + 1, label: "", name: extrasForm.passengers.find((item) => item.ordinal === extrasForm.adultCount + index)?.name })),
                          ...Array.from({ length: extrasForm.infantCount }, (_, index) => ({ ordinal: extrasForm.adultCount + extrasForm.childCount + index, type: "INFANT" as const, typeIndex: index + 1, label: "", name: extrasForm.passengers.find((item) => item.ordinal === extrasForm.adultCount + extrasForm.childCount + index)?.name })),
                        ]}
                      />
                    </Can>
                  )}
                </div>
              </div>
            </div>
          )}
          {/* Sub-Card C: Payment & Order Review Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <DollarSign className="size-4 text-primary" />
                <T source="Payment & Order Review" />
              </span>
              <span className="text-xs font-medium text-muted-foreground"><T source="Prices in USD" /></span>
            </div>
            {currencyError ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                <span>{translateUi(currencyError)}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setCurrencyRetry(value => value + 1)}><T source="Try again" /></Button>
              </div>
            ) : !currencyReady && <div role="status">
              <span className="sr-only"><T source="Loading settlement currencies…" /></span>
              <Skeleton className="h-5 w-32 rounded-md" />
            </div>}

            {mode !== "partner" && (
              <>
                <label className="block space-y-1.5 text-xs font-semibold"><span><T source="Booking payment currency" /></span>
                  <Select value={extrasForm.settlementCurrencyCode} disabled={busy || !currencyReady} onChange={event => { setForm(v => ({ ...v, settlementCurrencyCode: event.target.value })); setDirty(true); }}>
                    {currencies.map(currency => <option key={currency.code} value={currency.code}>{currency.code}</option>)}
                  </Select>
                </label>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="customer-collector"><T source="Customer collected by" /></label>
                  <Select id="customer-collector" className="h-10 w-full rounded-xl border bg-background px-3 text-sm" value={extrasForm.customerCollectionMode} onChange={(event) => update("customerCollectionMode", event.target.value as BookingForm["customerCollectionMode"])}>
                    <option value="PARTNER">{translateUi("Partner")}</option>
                    <option value="FOURTH_PIRAMIDA">{translateUi("Fourth Piramida")}</option>
                  </Select>
                </div>
              </>
            )}

            {(mode === "partner" || extrasForm.customerCollectionMode === "FOURTH_PIRAMIDA") && (
              <div className={`grid gap-4 sm:grid-cols-2 ${mode !== "partner" ? "pt-2 border-t border-border/60" : ""}`}>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground" htmlFor="cust-curr">
                    <T source="Collection currency" />
                  </label>
                  <Select id="cust-curr" className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm" value={extrasForm.customerCurrencyCode || "USD"}
                    onChange={(event) => update("customerCurrencyCode", event.target.value)}>
                    {["USD", "EUR", "GBP", "EGP"].map((code) => <option key={code} value={code}>{code}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between" htmlFor="fp-coll">
                    <span><T source={mode === "partner" ? "On-tour Cash Collection" : "Amount to collect"} /></span>
                    {mode === "partner" && <span className="text-muted-foreground font-normal text-[11px]">({translateUi("Optional")})</span>}
                  </label>
                  <CollectionAmountInput id="fp-coll" value={extrasForm.expectedFpCollectionAmount}
                    onChange={value => update("expectedFpCollectionAmount", value)} required={mode !== "partner"} disabled={busy} />
                  {mode === "partner" && (
                    <p className="text-[10px] text-muted-foreground">
                      <T source="Only enter an amount if Fourth Piramida should collect cash from the guest during pickup/tour." />
                    </p>
                  )}
                </div>
                {crossCurrencyPreview && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <div className="flex items-center justify-between font-semibold">
                      <span><T source="Estimated collection conversion:" /></span>
                      <span className="font-mono text-sm font-bold">{crossCurrencyPreview}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-normal">
                      <T source="Guest collection currency differs from booking settlement currency. The final exchange rate is frozen upon booking confirmation." />
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Live B2B Quote Card */}
            {quote && (
              <div data-price-breakdown className="relative overflow-hidden rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-3.5 shadow-2xs">
                {quote.promotion && (
                  <BorderBeam size={100} duration={8} colorFrom="#d4af37" colorTo="#8a6d1f" />
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                    <DollarSign className="size-4" />
                    <span><T source="Price breakdown" /></span>
                  </span>
                  {quote.promotion && (
                    <ShinyBadge variant="gold" className="text-[10px] px-2.5 py-0.5">{<T source={"{value0} {value1}"} values={{ value0: (translateUi("Promo Applied:")), value1: (quote.promotion.code) }} />}</ShinyBadge>
                  )}
                </div>

                <div className="space-y-2 text-xs">
                  {quote.lines.map((line, idx) => (
                    <div
                      key={`${line.code}-${idx}`}
                      className="flex items-start justify-between gap-3 text-muted-foreground"
                    >
                      <span>
                        {translateUi(line.label)}{line.pricingUnit === "PER_PASSENGER" && line.chargeUnit ? <T source={"· {value0}"} values={{ value0: (translateUi(line.chargeUnit === "ADULT" ? "Adults" : line.chargeUnit === "CHILD" ? "Children" : "Infants")) }} /> : ""} × {line.quantity}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-foreground">{line.totalSettlementAmount ?? line.totalUsd}{" "}{line.settlementCurrencyCode ?? translateUi("USD")}</span>
                    </div>
                  ))}
                </div>

                {Number(quote.discountUsdAmount) > 0 && (
                  <div className="flex justify-between gap-3 text-xs pt-2 border-t border-primary/10">
                    <span className="font-medium text-emerald-700 dark:text-emerald-300"><T source="Discount" /></span>
                    <span className="tabular-nums font-bold text-emerald-600 dark:text-emerald-400">−{quote.discountUsdAmount}{" "}<T source="USD" /></span>
                  </div>
                )}
                <div className="pt-3 border-t border-primary/20 flex items-center justify-between gap-3 text-sm font-bold text-foreground">
                  <span><T source="Total tour price" /></span>
                  <span className="text-lg text-primary tabular-nums font-bold">
                    <NumberTicker value={Number(quote.finalUsdAmount) || 0} decimalPlaces={2} />{" "}<T source="USD" />
                  </span>
                </div>
                {quote.settlementCurrencyCode !== "USD" && (
                  <p className="text-xs text-muted-foreground font-medium">
                    <T source="Settlement: {amount} {currency}" values={{ amount: quote.settlementAmount, currency: quote.settlementCurrencyCode }} />
                  </p>
                )}
                <p className="text-[11px] font-normal text-muted-foreground"><T source="Updates automatically. The final price is checked when you book." /></p>
              </div>
            )}

            {quotePending && (
              <div role="status" className="flex items-center gap-2 p-3 rounded-xl bg-muted/40 text-xs text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin text-primary" />
                <span><T source="Calculating your price…" /></span>
              </div>
            )}
            {quoteError && (
              <div role="alert" className="space-y-2 rounded-xl bg-destructive/10 border border-destructive/20 p-3 text-xs">
                <p className="text-destructive font-medium">{translateUi(quoteError)}</p>
                <Button variant="outline" size="sm" onClick={() => { setQuoteResult(null); setQuoteRetry((value) => value + 1); }}>
                  <T source="Retry price calculation" />
                </Button>
              </div>
            )}

{/* In-Step Duplicate Warning when user is at payment */}
            {duplicateWarnings.length > 0 && !acknowledgeDuplicate && (
              <div
                id="duplicate-warning-payment"
                data-duplicate-warning
                tabIndex={-1}
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5 scroll-mt-28 scroll-mb-28 ring-2 ring-amber-500/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <AlertCircle className="size-4 text-amber-600 shrink-0" />
                    <span><T source="Potential Duplicate Booking Detected" /></span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTimeout(() => highlightAndScrollToField("#duplicate-warning-payment", { block: "center", focus: true }), 150);
                    }}
                    className="h-7 text-[11px] px-2 rounded-lg font-medium cursor-pointer"
                  >
                    <T source="Review" />
                  </Button>
                </div>
                <label className="flex items-start gap-2 text-xs font-semibold text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={acknowledgeDuplicate}
                    onChange={(e) => setAcknowledgeDuplicate(e.target.checked)}
                    className="size-4 rounded border-input text-amber-600 focus:ring-amber-500 mt-0.5 shrink-0"
                  />
                  <span className="leading-snug">
                    <T source="I verified that this is an intentional repeat reservation and wish to proceed." />
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>
      </EditorSection>
    </div>}
  </EditorDialog>

  {/* Duplicate Booking Confirmation Modal */}
  <DialogRoot open={duplicateConfirmOpen} onOpenChange={setDuplicateConfirmOpen}>
    <DialogContent
      plain
      className="max-w-md border border-amber-500/40 bg-card p-6 shadow-2xl rounded-2xl space-y-4"
    >
      <div className="flex items-start gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400">
          <AlertCircle className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
            <T source="Potential Duplicate Booking Detected" />
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            <T source="Our system found existing bookings with matching signals:" />
          </DialogDescription>
        </div>
      </div>

      {duplicateWarnings.length > 0 && (
        <div className="space-y-2 max-h-48 overflow-y-auto rounded-xl border border-border/80 bg-muted/20 p-2.5">
          {duplicateWarnings.map((item) => (
            <div
              key={item.bookingId}
              className="rounded-lg bg-background p-2.5 border border-border/60 flex items-center justify-between gap-2 text-xs"
            >
              <span className="font-mono font-bold text-foreground">
                {item.officialReference ?? <T source="Draft reference" />}
              </span>
              <span className="text-muted-foreground text-[11px]">
                <T source="Signals:" /> {item.matchedSignals.map((signal) => localizedCode(signal, translateUi)).join(", ")}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-950 dark:text-amber-200">
        <T source="I verified that this is an intentional repeat reservation and wish to proceed." />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDuplicateConfirmOpen(false);
            const targetSec = activeSection === 2 ? 2 : 1;
            const targetSel = activeSection === 2 ? "#duplicate-warning-payment" : "#duplicate-warning-banner";
            navigateToSection(targetSec);
            setTimeout(() => {
              highlightAndScrollToField(targetSel, { block: "center", focus: true });
            }, 150);
          }}
          className="text-xs h-9 rounded-xl font-medium cursor-pointer"
        >
          <T source="Review" />
        </Button>
        <Button
          type="button"
          onClick={() => {
            setDuplicateConfirmOpen(false);
            setAcknowledgeDuplicate(true);
            void handleSubmitReservation(true);
          }}
          className="gap-1.5 h-9 rounded-xl bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] font-bold text-xs shadow-xs border-0 cursor-pointer"
        >
          <Check className="size-3.5" />
          <span><T source="Confirm" /> & <T source="Book now" /></span>
        </Button>
      </div>
    </DialogContent>
  </DialogRoot>
</>
);
}

export function BookingDialog(props: BookingDialogProps) { const allowed = useCan(props.initialDraftId ? "bookings.edit" : "bookings.create"); return allowed ? <BookingDialogEditor {...props} /> : props.initialDraftId ? <BookingDraftReadOnly mode={props.mode} bookingId={props.initialDraftId} onClose={props.onExit} /> : null; }
