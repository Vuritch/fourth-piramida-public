"use client";
import { displayDate } from "@/lib/date-display";

import { Can, useCan } from "@/components/access-provider";

import { BookingRequirementsPanel } from "./booking-requirements-panel";
import dynamic from "next/dynamic";
import { validateRequirements, validateDocumentContext, type RequirementsContext } from "@/lib/booking-requirements-validation";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { BookingPriceReceipt } from "./booking-price-receipt";
import { BookingWalletSummary } from "./booking-wallet-summary";
import { BookingPickupSummary } from "./booking-pickup-summary";
import { CancellationFinancialStrip } from "./cancellation-financial-strip";
import { Skeleton } from "@/components/ui/skeleton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { validateRoomNumber } from "@/lib/room-validation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  FileText,
  History,
  LoaderCircle,
  MessageSquare,
  MessageSquareText,
  Pencil,
  PencilLine,
  RotateCcw,
  Sparkles,
  Tag,
  Users,
  XCircle,
} from "lucide-react";

type Passenger = Readonly<{
  ordinal?: number;
  name: string | null;
  ageYears?: number | null;
  nationality: string | null;
  birthDate: string | null;
  identityNumber: string | null;
  passportNumber?: string | null;
  identityExpiry: string | null;
}>;

export type ManifestExceptionCase = Readonly<{
  id: string;
  kind: string;
  status: string;
  requestNote: string;
  proposedAmount: string | number;
  finalAmount: string | number | null;
  currencyCode: string;
  affectedAdultCount: number;
  affectedChildCount: number;
  affectedInfantCount: number;
  affectedEntitlementAmount: string | number | null;
  requestedAt: string;
  decisionReason: string | null;
  decisionDetails?: { withdrawn?: boolean } | null;
}>;

type Detail = Readonly<{
  id?: string;
  version: number;
  businessRulesVersion: number;
  approvalStatus: string;
  canEditBeforeConfirmation?: boolean;
  hasPendingAmendment?: boolean;
  completionStatus?: string;
  exceptionStatus?: string;
  officialReference: string;
  leadGuestName: string | null;
  leadGuestPhone: string | null;
  leadGuestEmail: string | null;
  adultCount: number;
  childCount: number;
  infantCount: number;
  passengers: readonly Passenger[];
  pickupHotelName: string | null;
  roomNumber: string | null;
  guestLanguageCode: string;
  guideAssignmentId: string | null;
  tagIds: string[];
  customTags: string[];
  serviceDate: string | null;
  departureLocalTime: string | null;
  pickupLocalTime: string | null;
  pickupPartnerNote: string | null;
  pickupAssignedAt: string | null;
  isPartiallyCancelled?: boolean;
  cancelledEntitlementAmount?: string | number | null;
  customerCollectionMode?: string | null;
  expectedFpCollectionAmount?: string | number | null;
  actualFpCollectionAmount?: string | number | null;
  exceptionCase?: ManifestExceptionCase | null;
  latestPartnerUpdate?: {
    id: string;
    createdAt: string;
    actorName: string | null;
    reason: string | null;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  } | null;
  notes?: string | null;
  lifecycleEvents?: readonly {
    id?: string;
    fromStatus?: string;
    toStatus: string;
    reason?: string | null;
    actorId?: string | null;
    createdAt?: string;
  }[];
  commercialSnapshot?: {
    settlementAmount: string;
    settlementCurrencyCode: string;
    details?: {
      lines?: {
        kind: "BASE" | "ADDON";
        code: string;
        label: string;
        quantity: number;
        amountUsd: string;
        totalUsd: string;
      }[];
    } | null;
  } | null;
  hasPendingRestoration?: boolean;
  pendingRestorationRequest?: {
    id: string;
    status: string;
    expiresAt: string;
    reason?: string | null;
    createdAt?: string | null;
  } | null;
  canRequestRestoration?: boolean;
}>;

export type BookingManifestDetail = Detail;

const BookingActivityPanel = dynamic(() => import("./booking-activity-panel").then(module => module.BookingActivityPanel), {
  loading: () => <Skeleton className="h-16 w-full rounded-xl" />,
});
const BookingDocumentsWorkspace = dynamic(() => import("./booking-document-panel").then(module => module.BookingDocumentsWorkspace), {
  loading: () => <Skeleton className="h-20 w-full rounded-xl" />,
});

const partnerFieldLabels: Record<string, string> = {
  productId: "Tour",
  serviceDate: "Tour Date",
  departureLocalTime: "Tour Time Slot",
  adultCount: "Adults",
  childCount: "Children",
  infantCount: "Infants",
  leadGuestName: "Lead Guest",
  leadGuestPhone: "WhatsApp Number",
  leadGuestEmail: "Lead Guest Email",
  guestLanguageCode: "Guide Language",
  pickupHotelName: "Hotel Name",
  roomNumber: "Room Number",
  customerCollectionMode: "Customer Collection",
  expectedFpCollectionAmount: "Amount to Collect",
  customerCurrencyCode: "Collection Currency",
  notes: "Booking Notes",
  partnerReference: "Partner Reference",
  passengers: "Travelers",
  extraServices: "Extra Services",
  requestedCapacityUnits: "Capacity units",
};

function getPartnerFieldLabel(key: string): string {
  if (partnerFieldLabels[key]) return partnerFieldLabels[key]!;
  if (key.startsWith("traveler:")) {
    const parts = key.split(":");
    if (parts.length >= 4 && parts[3] === "name") {
      const type = parts[1] === "adult" ? "Adult" : parts[1] === "child" ? "Child" : "Infant";
      return `Traveler Name (${type} ${parts[2]})`;
    }
    return "Traveler Name";
  }
  return key;
}

function formatPartnerFieldDisplay(key: string, value: unknown, t: (k: string) => string): string {
  if (value === null || value === undefined || value === "") return t("Not provided");
  if (key === "serviceDate" && typeof value === "string") return displayDate(value);
  if (key === "customerCollectionMode") {
    return value === "FOURTH_PIRAMIDA" ? t("Fourth Piramida") : t("Partner Agency");
  }
  if (key === "passengers" && Array.isArray(value)) {
    return `${value.length} ${t("travelers")}`;
  }
  if (key === "extraServices" && (value === "None" || value === "none")) {
    return t("None");
  }
  return String(value);
}

function timeLabel(time: string): string {
  return uiDateTimeFormat(currentUiLocale(), { hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23", timeZone: "UTC" }).format(
    new Date(`2000-01-01T${time}:00Z`)
  );
}

function scrollToElementInDialog(elementId: string, extraOffset = 56) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(elementId);
  if (!el) return;
  const scrollContainer =
    el.closest<HTMLElement>('[data-slot="dialog-body"]') ??
    el.closest<HTMLElement>(".overflow-y-auto");
  if (!scrollContainer) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const containerRect = scrollContainer.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const currentScrollTop = scrollContainer.scrollTop;
  const targetScrollTop = currentScrollTop + (elRect.top - containerRect.top) - extraOffset;

  scrollContainer.scrollTo({
    top: Math.max(0, targetScrollTop),
    behavior: "smooth",
  });
}

function formatTagDisplay(raw: string): string {
  const demoMatch = raw.match(/^([a-zA-Z\s]+?)\s+Demo\s+\d+$/i);
  if (demoMatch && demoMatch[1]) {
    const root = demoMatch[1].trim();
    if (/accessibility/i.test(root)) return "Accessibility Assistance";
    if (/airport/i.test(root)) return "Airport Transfer";
    if (/vip/i.test(root)) return "VIP Handling";
    if (/urgent/i.test(root)) return "Urgent Priority";
    if (/family/i.test(root)) return "Family / Children";
    if (/group/i.test(root)) return "Group Booking";
    if (/arabic/i.test(root)) return "Arabic Speaker";
    if (/german/i.test(root)) return "German Speaker";
    return root;
  }
  return raw;
}

export function BookingManifestPanel({
  base,
  bookingId,
  refreshSignal = 0,
  onAccessLost,
  onChanged,
  onOpenCancellation,
  onOpenRestoration,
  onEditAvailabilityChange,
  onOpenChanges,
  onReviewedVersionChange,
  targetSection,
  initialDetail,
}: Readonly<{
  base: string;
  bookingId: string;
  refreshSignal?: number;
  onAccessLost?: () => void;
  onChanged?: () => void;
  onOpenCancellation?: () => void;
  onOpenRestoration?: () => void;
  onEditAvailabilityChange?: (canEdit: boolean) => void;
  onOpenChanges?: (() => void) | undefined;
  onReviewedVersionChange?: (version: number | undefined) => void;
  targetSection?: string | null;
  initialDetail?: Detail | undefined;
}>) {
  const translateUi = useT();
  const canEditBooking = useCan("bookings.edit"),
    canDocuments = useCan("bookings.documents");
  const isAdmin = base.includes("/platform/");

  const [detail, setDetail] = useState<Detail | null>(null);
  const [activityOpened, setActivityOpened] = useState(false);
  const firstDetail = useRef(initialDetail);
  const [reviewedVersion, setReviewedVersion] = useState<number | undefined>();
  const [remoteChange, setRemoteChange] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveRevision, setLiveRevision] = useState(0);
  const reviewedVersionRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    reviewedVersionRef.current = reviewedVersion;
    onReviewedVersionChange?.(reviewedVersion);
  }, [reviewedVersion, onReviewedVersionChange]);

  const partnerChanges = useMemo(() => {
    if (!detail?.latestPartnerUpdate?.after) return [];
    const after = { ...detail.latestPartnerUpdate.after };
    const before = { ...(detail.latestPartnerUpdate.before ?? {}) };

    if (!("extraServices" in after) && ("selectedOptionChoiceIds" in after || "selectedOptionQuantities" in after)) {
      const choiceIds = (Array.isArray(after["selectedOptionChoiceIds"]) ? after["selectedOptionChoiceIds"] : []) as string[];
      const bChoiceIds = (Array.isArray(before["selectedOptionChoiceIds"]) ? before["selectedOptionChoiceIds"] : []) as string[];
      const qMap = (after["selectedOptionQuantities"] && typeof after["selectedOptionQuantities"] === "object" ? after["selectedOptionQuantities"] : {}) as Record<string, number>;
      const bQMap = (before["selectedOptionQuantities"] && typeof before["selectedOptionQuantities"] === "object" ? before["selectedOptionQuantities"] : {}) as Record<string, number>;

      const formatList = (ids: string[], q: Record<string, number>) => {
        if (!ids.length) return "None";
        return ids.map((id) => `${q[id] ?? 1}x Extra Service`).join(", ");
      };

      before["extraServices"] = formatList(bChoiceIds, bQMap);
      after["extraServices"] = formatList(choiceIds, qMap);
    }

    const ignoredKeys = new Set([
      "selectedOptionChoiceIds",
      "selectedOptionQuantities",
      "selectedOptionPassengerQuantities",
      "consumedOptionChoiceIds",
      "promotionCode",
      "id",
      "version",
      "businessRulesVersion",
      "productId",
      "partnerCompanyId",
      "createdAt",
      "updatedAt",
    ]);
    const allKeys = Object.keys(after);
    return allKeys
      .filter((key) => {
        if (ignoredKeys.has(key)) return false;
        const bVal = JSON.stringify(before[key] ?? null);
        const aVal = JSON.stringify(after[key] ?? null);
        return bVal !== aVal;
      })
      .map((key) => ({
        key,
        label: getPartnerFieldLabel(key),
        before: before[key],
        after: after[key],
      }));
  }, [detail?.latestPartnerUpdate]);

  const [requirements, setRequirements] = useState<RequirementsContext | null>(null);
  const [hasDocRequirements, setHasDocRequirements] = useState(false);
  const [docContext, setDocContext] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const cancellationPending = detail?.exceptionCase?.status === "PENDING";
  const bookingClosed =
    ["CANCELLED", "NO_SHOW"].includes(detail?.exceptionStatus ?? "") ||
    detail?.approvalStatus === "CANCELLED";

  const panelRef = useRef<HTMLDivElement>(null);

  const scrollToCancellation = useCallback(() => {
    const timer = setTimeout(() => {
      scrollToElementInDialog("booking-cancellation-notice", 56);
      const el = document.getElementById("booking-cancellation-notice");
      if (el) {
        el.classList.add("ring-2", "ring-rose-500/60", "ring-offset-2", "transition-all", "duration-500");
        setTimeout(() => {
          el.classList.remove("ring-2", "ring-rose-500/60", "ring-offset-2");
        }, 2500);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, []);

  const scrollToDocuments = useCallback(() => {
    const runScroll = () => {
      const targetId = document.getElementById("booking-document-upload")
        ? "booking-document-upload"
        : "booking-document-upload-section";
      const el = document.getElementById(targetId);
      if (el) {
        scrollToElementInDialog(targetId, 48);
        el.classList.add("ring-2", "ring-primary/70", "ring-offset-2", "transition-all", "duration-500");
        setTimeout(() => {
          el.classList.remove("ring-2", "ring-primary/70", "ring-offset-2");
        }, 3000);
      }
    };
    const t1 = setTimeout(runScroll, 100);
    const t2 = setTimeout(runScroll, 300);
    const t3 = setTimeout(runScroll, 600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, []);

  useEffect(() => {
    if (targetSection === "cancellation" && detail) {
      return scrollToCancellation();
    }
    if (targetSection === "documents") {
      const el = document.getElementById("booking-document-upload") ?? document.getElementById("booking-document-upload-section");
      if (el) {
        return scrollToDocuments();
      }
      const interval = setInterval(() => {
        const found = document.getElementById("booking-document-upload") ?? document.getElementById("booking-document-upload-section");
        if (found) {
          clearInterval(interval);
          scrollToDocuments();
        }
      }, 60);
      const timeout = setTimeout(() => clearInterval(interval), 4000);
      return () => {
        clearInterval(interval);
        clearTimeout(timeout);
      };
    }
  }, [targetSection, detail, hasDocRequirements, docContext, scrollToCancellation, scrollToDocuments]);

  useEffect(() => {
    function handleScrollEvent(e: Event) {
      const sec = (e as CustomEvent<{ section?: string }>).detail?.section;
      if (sec === "documents") {
        scrollToDocuments();
      } else if (sec === "cancellation") {
        scrollToCancellation();
      }
    }
    window.addEventListener("booking:scroll-section", handleScrollEvent);
    return () => window.removeEventListener("booking:scroll-section", handleScrollEvent);
  }, [scrollToDocuments, scrollToCancellation]);

  const prevReqsRef = useRef<unknown>(null);
  useEffect(() => {
    if (targetSection === "cancellation" && requirements && prevReqsRef.current !== requirements) {
      prevReqsRef.current = requirements;
      const timer = setTimeout(() => {
        scrollToElementInDialog("booking-cancellation-notice", 56);
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [targetSection, requirements]);

  // Inline Hotel & Room Quick Edit State
  const [isEditingPickup, setIsEditingPickup] = useState(false);
  const [hotelInput, setHotelInput] = useState("");
  const [roomInput, setRoomInput] = useState("");
  const [hotelError, setHotelError] = useState<string | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [savingPickup, setSavingPickup] = useState(false);

  const canEditPickup = Boolean(
    canEditBooking &&
      detail &&
      (detail.approvalStatus !== "CONFIRMED" || requirements?.canEdit) &&
      !detail.hasPendingAmendment &&
      !cancellationPending &&
      !bookingClosed
  );

  useEffect(() => {
    const canEdit =
      canEditBooking &&
      Boolean(
        detail &&
          (requirements?.canEdit || detail.canEditBeforeConfirmation || isAdmin) &&
          !(isAdmin && detail.hasPendingAmendment) &&
          !cancellationPending &&
          !bookingClosed
      );
    onEditAvailabilityChange?.(canEdit);
    if (!canEditPickup) setIsEditingPickup(false);
  }, [
    detail,
    requirements,
    cancellationPending,
    bookingClosed,
    isAdmin,
    canEditBooking,
    canEditPickup,
    onEditAvailabilityChange,
  ]);

  // Tags
  const [tags, setTags] = useState<{ id: string; label: string }[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/${base.includes("/partner/") ? "partner" : "platform"}/booking-tags`, {
      signal: controller.signal,
    })
      .then(async (response) => (response.ok ? (await response.json()).data : []))
      .then(setTags)
      .catch(() => undefined);
    return () => controller.abort();
  }, [base]);

  function refresh() {
    setRefreshKey((value) => value + 1);
    onChanged?.();
  }

  function beginPickupEdit(focusField?: "hotel" | "room") {
    if (!detail || !canEditPickup) return;
    setReviewedVersion(Number.isInteger(detail.version) ? detail.version : undefined);
    setRemoteChange(false);
    setIsEditingPickup(true);
    pickupFocus.current = focusField ?? "hotel";
    if (isEditingPickup && focusField) {
      const input = document.getElementById(focusField === "room" ? "pickup-room-input" : "pickup-hotel-input");
      if (input instanceof HTMLInputElement) { pickupFocus.current = null; input.focus(); input.select(); }
    }

  }

  const pickupFocus = useRef<"hotel" | "room" | null>(null);
  useEffect(() => {
    if (!isEditingPickup || !pickupFocus.current) return;
    const field = pickupFocus.current;
    pickupFocus.current = null;
    const card = document.getElementById("booking-pickup-accommodation");
    scrollToElementInDialog("booking-pickup-accommodation", 56);
    // A user who has already chosen a field owns the focus from that point on.
    if (card?.contains(document.activeElement)) return;
    const input = document.getElementById(field === "room" ? "pickup-room-input" : "pickup-hotel-input");
    if (input instanceof HTMLInputElement) { input.focus(); input.select(); }
  }, [isEditingPickup]);

  const isEditingPickupRef = useRef(isEditingPickup);
  isEditingPickupRef.current = isEditingPickup;
  const accessLostRef = useRef(onAccessLost);
  accessLostRef.current = onAccessLost;
  const canDocumentsRef = useRef(canDocuments);
  canDocumentsRef.current = canDocuments;
  const loadedRef = useRef(false);
  const requestGeneration = useRef(0);
  const requestController = useRef<AbortController | null>(null);

  const loadDetail = useCallback(
    async (mode: "initial" | "background") => {
      if (mode === "background" && document.visibilityState !== "visible") return;
      const generation = ++requestGeneration.current;
      requestController.current?.abort();
      const controller = new AbortController();
      requestController.current = controller;
      try {
        const preloaded = mode === "initial" && firstDetail.current?.id === bookingId ? firstDetail.current : undefined;
        const detailRes = preloaded ? null : await fetch(`${base}/submitted/${encodeURIComponent(bookingId)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const detailBody: { data?: Detail; message?: string } = detailRes ? await detailRes.json() : { data: preloaded };
        if (detailRes && !detailRes.ok) {
          if (detailRes.status === 403 || detailRes.status === 404) {
            if (generation === requestGeneration.current) {
              setDetail(null);
              setRequirements(null);
              loadedRef.current = false;
              if (accessLostRef.current) {
                accessLostRef.current();
              } else {
                setError(detailBody.message ?? "The booking was not found.");
              }
            }
            return;
          }
          throw new Error(detailBody.message ?? "Unable to load booking details.");
        }
        if (!detailBody.data || detailBody.data.id !== bookingId || typeof detailBody.data.approvalStatus !== "string") {
          throw new Error(detailBody.message ?? "Unable to load booking details.");
        }
        const [nextRequirements, docRequirements] = await Promise.all([
          detailBody.data.approvalStatus === "CONFIRMED"
            ? fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/requirements`, {
                cache: "no-store",
                signal: controller.signal,
              })
                .then(readApiData<unknown>)
                .then(validateRequirements)
            : Promise.resolve(null),
          canDocumentsRef.current
            ? fetch(`${base}/drafts/${encodeURIComponent(bookingId)}/document-context`, {
                cache: "no-store",
                signal: controller.signal,
              })
                .then(readApiData<unknown>)
                .then((value) => validateDocumentContext<{ requirements: readonly unknown[] }>(value))
            : Promise.resolve(null),
        ]);
        if (controller.signal.aborted || generation !== requestGeneration.current) return;
        const dirty = isEditingPickupRef.current;
        setDetail(detailBody.data);
        setRequirements(nextRequirements);
        setHasDocRequirements(prev => (docRequirements ? Boolean(docRequirements?.requirements.length) : prev));
        if (docRequirements) setDocContext(docRequirements);
        if (!dirty) {
          setHotelInput(detailBody.data.pickupHotelName ?? "");
          setRoomInput(detailBody.data.roomNumber ?? "");
          setReviewedVersion(Number.isInteger(detailBody.data.version) ? detailBody.data.version : undefined);
          setRemoteChange(false);
        } else if (
          Number.isInteger(detailBody.data.version) &&
          detailBody.data.version !== reviewedVersionRef.current
        ) {
          setRemoteChange(true);
        }
        setError(null);
        setLiveError(null);
        setLiveRevision((value) => value + 1);
        loadedRef.current = true;
        firstDetail.current = undefined;
      } catch (cause) {
        if (controller.signal.aborted || generation !== requestGeneration.current) return;
        firstDetail.current = undefined;
        const message = requestErrorMessage(cause, "Unable to load booking details.");
        if (mode === "initial") setError(message);
        else setLiveError(message);
      } finally {
        if (requestController.current === controller) requestController.current = null;
      }
    },
    [base, bookingId]
  );

  const lastBookingIdRef = useRef(bookingId);
  useEffect(() => {
    const isNew = lastBookingIdRef.current !== bookingId;
    lastBookingIdRef.current = bookingId;
    if (isNew) {
      setDetail(null);
      setRequirements(null);
      setHasDocRequirements(false);
      setDocContext(null);
      setError(null);
      setLiveError(null);
      setRemoteChange(false);
      setReviewedVersion(undefined);
      reviewedVersionRef.current = undefined;
      setHotelInput("");
      setRoomInput("");
      setIsEditingPickup(false);
      loadedRef.current = false;
      void loadDetail("initial");
    } else {
      void loadDetail(loadedRef.current ? "background" : "initial");
    }
    return () => {
      requestGeneration.current += 1;
      requestController.current?.abort();
    };
  }, [bookingId, loadDetail]);

  const previousRefreshSignals = useRef({ refreshKey, refreshSignal });
  useEffect(() => {
    const previous = previousRefreshSignals.current;
    previousRefreshSignals.current = { refreshKey, refreshSignal };
    if (
      (previous.refreshKey === refreshKey && previous.refreshSignal === refreshSignal) ||
      !loadedRef.current
    )
      return;
    void loadDetail("background");
  }, [loadDetail, refreshKey, refreshSignal]);

  // Handle Quick Inline Hotel & Room Save
  async function handleSavePickup(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || detail.hasPendingAmendment || cancellationPending || bookingClosed) return;
    if (!Number.isInteger(reviewedVersion)) {
      toast.error(translateUi("Reload the latest booking version before saving."));
      return;
    }

    const trimmedHotel = hotelInput.trim();
    const trimmedRoom = roomInput.trim();

    setHotelError(null);
    if (!trimmedHotel) { setHotelError(translateUi("Hotel name is required.")); return; }

    const isRoomRequired = false;
    const roomErr = validateRoomNumber(trimmedRoom, isRoomRequired);
    if (roomErr) {
      setRoomError(roomErr);
      toast.error(translateUi(roomErr));
      return;
    }
    setRoomError(null);

    if (trimmedHotel === (detail.pickupHotelName ?? "") && trimmedRoom === (detail.roomNumber ?? "")) {
      setIsEditingPickup(false);
      return;
    }

    setSavingPickup(true);
    try {
      let response = await fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/amendments/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: reviewedVersion,
          reason: isAdmin ? "Admin updated pickup details" : "Partner updated pickup details",
          fields: {
            pickupHotelName: trimmedHotel,
            roomNumber: trimmedRoom ? trimmedRoom : null,
          },
        }),
      });

      if (!response.ok && isAdmin && detail.completionStatus === "COMPLETED") {
        response = await fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/admin-corrections`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: reviewedVersion,
            reason: "Admin updated pickup hotel and room details",
            fields: {
              pickupHotelName: trimmedHotel,
              roomNumber: trimmedRoom ? trimmedRoom : null,
            },
          }),
        });
      }

      if (response.ok) setIsEditingPickup(false);
      const body = (await response.json()) as {
        message?: string;
        data?: { id?: string; bookingId?: string; partnerNotified?: boolean };
      };
      if (!response.ok) {
        throw new Error(body.message ?? "Failed to update pickup details.");
      }
      if (typeof body.data?.id !== "string" || body.data.bookingId !== bookingId) {
        toast.warning(
          translateUi("The update response could not be verified. Reload details before making another change.")
        );
        refresh();
        return;
      }

      toast.success(
        isAdmin
          ? body.data.partnerNotified
            ? translateUi("Pickup details saved and Partner notified.")
            : translateUi("Pickup details updated successfully.")
          : translateUi("Change request sent to Admin. Your confirmed booking stays unchanged until approval.")
      );
      setIsEditingPickup(false);
      refresh();
    } catch (err) {
      toast.error(requestErrorMessage(err, "Unable to save pickup details."));
    } finally {
      setSavingPickup(false);
    }
  }

  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
        <p className="font-semibold">{translateUi("Unable to load booking")}</p>
        <p className="mt-1 text-xs">{translateUi(error)}</p>
        <Button variant="outline" size="sm" onClick={() => {
          setError(null);
          void loadDetail("initial");
        }} className="mt-2 text-xs">
          <T source="Reload requirement details" />
        </Button>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-4 animate-in fade-in-50 duration-200" role="status" aria-label={translateUi("Loading booking details…")}>
        {/* Header bar skeleton */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl border border-border/80 bg-muted/20">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-6 w-24 rounded-lg" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-28 rounded-md" />
          </div>
        </div>

        {/* Guest & Hotel Pickup Skeleton */}
        <div className="p-4 rounded-2xl border border-border/80 bg-card space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-40 rounded" />
            <Skeleton className="h-4 w-20 rounded" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5 p-3 rounded-xl bg-muted/30 border border-border/50">
              <Skeleton className="h-3 w-16 rounded" />
              <Skeleton className="h-4 w-32 rounded" />
            </div>
            <div className="space-y-1.5 p-3 rounded-xl bg-muted/30 border border-border/50">
              <Skeleton className="h-3 w-20 rounded" />
              <Skeleton className="h-4 w-36 rounded" />
            </div>
          </div>
        </div>

        {/* Price breakdown & Commercial card skeleton */}
        <div className="p-4 rounded-2xl border border-border/80 bg-card space-y-3">
          <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-3.5 w-20 rounded" />
          </div>
          <div className="space-y-2 pt-1">
            <div className="flex justify-between">
              <Skeleton className="h-3.5 w-32 rounded" />
              <Skeleton className="h-3.5 w-16 rounded" />
            </div>
            <div className="flex justify-between">
              <Skeleton className="h-3.5 w-24 rounded" />
              <Skeleton className="h-3.5 w-14 rounded" />
            </div>
            <div className="flex justify-between pt-2 border-t border-border/40">
              <Skeleton className="h-4 w-20 rounded" />
              <Skeleton className="h-4 w-20 rounded" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const passengerTotal = detail.adultCount + detail.childCount + detail.infantCount;

  // Cancellation & Exception Information
  const exceptionCase = detail.exceptionCase;
  const affectedGuestsTotal =
    (exceptionCase?.affectedAdultCount ?? 0) +
    (exceptionCase?.affectedChildCount ?? 0) +
    (exceptionCase?.affectedInfantCount ?? 0);
  const isPartiallyCancelled = Boolean(
    detail.isPartiallyCancelled ||
      (detail.cancelledEntitlementAmount &&
        Number(detail.cancelledEntitlementAmount) > 0 &&
        detail.exceptionStatus !== "CANCELLED") ||
      (exceptionCase &&
        affectedGuestsTotal > 0 &&
        affectedGuestsTotal < passengerTotal &&
        detail.exceptionStatus !== "CANCELLED")
  );
  const isNoShow = detail.exceptionStatus === "NO_SHOW";
  const hasCancellation = Boolean(
    (detail.exceptionStatus && detail.exceptionStatus !== "NONE") || exceptionCase || isPartiallyCancelled
  );
  const cancellationStatus =
    exceptionCase?.status ??
    (detail.exceptionStatus === "PENDING_CANCELLATION" ? "PENDING" : detail.exceptionStatus);
  const cancellationApproved = ["APPROVED", "APPLIED", "WAIVED", "OVERRIDDEN"].includes(cancellationStatus ?? "");
  const cancellationWithdrawn = exceptionCase?.decisionDetails?.withdrawn === true;
  const rejectionEvent = detail.lifecycleEvents?.slice().reverse().find((e) => e.toStatus === "REJECTED");
  const rejectionReason = rejectionEvent?.reason || detail.notes || null;

  const withdrawalEvent = detail.lifecycleEvents?.slice().reverse().find((e) => e.toStatus === "WITHDRAWN");
  const withdrawalReason = withdrawalEvent?.reason || detail.notes || null;
  const isWithdrawnByAdmin = Boolean(
    withdrawalReason?.toLowerCase().includes("admin") ||
    withdrawalReason?.toLowerCase().includes("platform")
  );

  const baseLines = (detail.commercialSnapshot?.details as any)?.lines?.filter(
    (l: any) => l.kind === "BASE"
  ) ?? [];
  const origAdults = (baseLines.find((l: any) => l.code === "ADULT")?.quantity as number | undefined) ??
    (exceptionCase?.affectedAdultCount ? detail.adultCount + exceptionCase.affectedAdultCount : detail.adultCount);
  const origChildren = (baseLines.find((l: any) => l.code === "CHILD")?.quantity as number | undefined) ??
    (exceptionCase?.affectedChildCount ? detail.childCount + exceptionCase.affectedChildCount : detail.childCount);
  const origInfants = (baseLines.find((l: any) => l.code === "INFANT")?.quantity as number | undefined) ??
    (exceptionCase?.affectedInfantCount ? detail.infantCount + exceptionCase.affectedInfantCount : detail.infantCount);

  const cancelledAdults = exceptionCase?.affectedAdultCount ?? Math.max(0, origAdults - detail.adultCount);
  const cancelledChildren = exceptionCase?.affectedChildCount ?? Math.max(0, origChildren - detail.childCount);
  const cancelledInfants = exceptionCase?.affectedInfantCount ?? Math.max(0, origInfants - detail.infantCount);
  const cancelledTotal = cancelledAdults + cancelledChildren + cancelledInfants;

  const currency =
    exceptionCase?.currencyCode ??
    detail.commercialSnapshot?.settlementCurrencyCode ??
    "USD";
  const affectedEntitlement = isPartiallyCancelled
    ? Number(exceptionCase?.affectedEntitlementAmount ?? detail.cancelledEntitlementAmount ?? 0)
    : (exceptionCase?.affectedEntitlementAmount != null
        ? Number(exceptionCase.affectedEntitlementAmount)
        : Number(detail.commercialSnapshot?.settlementAmount ?? 0));
  const proposedFee =
    exceptionCase?.proposedAmount != null ? Number(exceptionCase.proposedAmount) : 0;
  const finalFee =
    exceptionCase?.finalAmount != null ? Number(exceptionCase.finalAmount) : null;
  const effectiveFee = finalFee ?? proposedFee;
  const estimatedRefund = Math.max(0, affectedEntitlement - effectiveFee);
  const isEntireParty =
    bookingClosed ||
    (cancellationPending && (affectedGuestsTotal === 0 || affectedGuestsTotal >= passengerTotal));

  const canDecideFees = isAdmin && cancellationStatus === "PENDING";
  const canManagePending = !isAdmin && cancellationStatus === "PENDING";
  const canCancelRemaining =
    !bookingClosed &&
    detail.completionStatus !== "COMPLETED" &&
    isPartiallyCancelled &&
    passengerTotal > 0 &&
    (isAdmin || detail.approvalStatus === "CONFIRMED");
  const showCancellationAction = Boolean(
    onOpenCancellation && (canDecideFees || canManagePending || canCancelRemaining)
  );


  // Render Hotel & Room accommodation controls
  const accommodationContent = (
    <div id="booking-pickup-accommodation" className="pt-2.5 border-t border-border/60 space-y-2.5 transition-all">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Building2 className="size-3.5 text-primary shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere] text-[11px] font-semibold text-foreground uppercase tracking-wider">
            <T source="Hotel Pickup & Accommodation" />
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {detail.pickupHotelName && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const dispatchText = [
                  `Ref: ${detail.officialReference}`,
                  `Guest: ${detail.leadGuestName || "-"}`,
                  detail.leadGuestPhone ? `Phone: ${detail.leadGuestPhone}` : null,
                  detail.pickupLocalTime ? `Pickup: ${timeLabel(detail.pickupLocalTime)}` : null,
                  `Hotel: ${detail.pickupHotelName}`,
                  detail.roomNumber ? `Room: ${detail.roomNumber}` : null,
                ]
                  .filter(Boolean)
                  .join(" | ");
                void navigator.clipboard.writeText(dispatchText);
                toast.success(translateUi("Copied pickup dispatch info to clipboard"));
              }}
              className="h-7 px-2 text-xs font-medium gap-1 rounded-lg"
              title={translateUi("Copy pickup dispatch info")}
            >
              <Copy className="size-3 text-muted-foreground" />
              <span className="hidden sm:inline"><T source="Copy Dispatch" /></span>
            </Button>
          )}

          {!isEditingPickup && canEditPickup && (
            <Button
              permission="bookings.edit"
              type="button"
              variant="outline"
              size="sm"
              onClick={() => beginPickupEdit()}
              className="h-7 px-2.5 text-xs font-medium gap-1 rounded-lg shrink-0 cursor-pointer"
            >
              <Pencil className="size-3" />
              <span><T source="Quick Edit Hotel & Room" /></span>
            </Button>
          )}
        </div>
      </div>

      {isEditingPickup ? (
        <form onSubmit={handleSavePickup} className="rounded-xl border border-primary/20 bg-primary/[0.02] p-3 space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1">
                <T source="Hotel Name" />
                <span className="text-rose-500">*</span>
              </span>
              <Input
                id="pickup-hotel-input"
                required
                aria-label={translateUi("Hotel name")}
                value={hotelInput}
                onChange={(e) => {
                  setHotelInput(e.target.value);
                  if (hotelError) setHotelError(null);
                }}
                placeholder={translateUi("e.g. Marriott Mena House")}
                maxLength={200}
                className={cn(
                  "h-8.5 text-xs rounded-lg transition-colors",
                  hotelError && "border-destructive focus-visible:ring-destructive/30"
                )}
                aria-invalid={Boolean(hotelError)}
              />
              {hotelError && (
                <p className="text-[11px] font-medium text-destructive flex items-center gap-1 mt-1">
                  <AlertCircle className="size-3 shrink-0" />
                  <span>{translateUi(hotelError)}</span>
                </p>
              )}
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-semibold text-foreground flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <T source="Room Number" />
                  <span className="text-[10px] text-muted-foreground font-normal">({translateUi("Optional")})</span>
                </span>
              </span>
              <Input
                id="pickup-room-input"
                aria-label={translateUi("Room number")}
                value={roomInput}
                onChange={(e) => {
                  setRoomInput(e.target.value);
                  if (roomError) {
                    setRoomError(validateRoomNumber(e.target.value, false));
                  }
                }}
                onBlur={() => {
                  setRoomError(validateRoomNumber(roomInput, false));
                }}
                placeholder={translateUi("e.g. 402, 12B, Suite 301")}
                maxLength={50}
                className={cn(
                  "h-8.5 text-xs rounded-lg transition-colors",
                  roomError && "border-destructive focus-visible:ring-destructive/30"
                )}
                aria-invalid={Boolean(roomError)}
              />
              {roomError && (
                <p className="text-[11px] font-medium text-destructive flex items-center gap-1 mt-1">
                  <AlertCircle className="size-3 shrink-0" />
                  <span>{translateUi(roomError)}</span>
                </p>
              )}
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/50">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={savingPickup}
              onClick={() => {
                setHotelInput(detail.pickupHotelName ?? "");
                setRoomInput(detail.roomNumber ?? "");
                setHotelError(null);
                setRoomError(null);
                setReviewedVersion(Number.isInteger(detail.version) ? detail.version : undefined);
                setRemoteChange(false);
                setIsEditingPickup(false);
              }}
              className="h-7.5 text-xs font-medium"
            >
              <T source="Cancel" />
            </Button>
            <Button
              permission="bookings.edit"
              type="submit"
              size="sm"
              disabled={savingPickup}
              className="h-7.5 px-3 text-xs font-semibold gap-1.5"
            >
              {savingPickup ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              <span><T source="Save Pickup Details" /></span>
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/30 border border-border/50 p-3 min-w-0">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <Building2 className="size-3 text-muted-foreground" aria-hidden="true" />
              <span><T source="Pickup Hotel" /></span>
            </div>
            <p className="font-bold text-foreground text-xs sm:text-sm break-words leading-snug">
              {detail.pickupHotelName || (
                <span className="text-muted-foreground italic font-normal">
                  <T source="Not assigned yet" />
                </span>
              )}
            </p>
          </div>

          <div className="shrink-0 text-end">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block leading-none mb-1">
              <T source="Room Number" />
            </span>
            {detail.roomNumber ? (
              <span className="inline-flex items-center rounded-lg bg-background border border-border/70 px-3 py-1 font-mono font-bold text-xs sm:text-sm text-foreground shadow-2xs">
                {detail.roomNumber}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                <T source="Room not filled yet" />
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div ref={panelRef} className="space-y-3.5 text-sm">
      {liveError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-100"
        >
          <span>
            <T source="The latest booking details could not be refreshed." /> {translateUi(liveError)}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadDetail("background")} className="h-7 text-xs">
            <T source="Try again" />
          </Button>
        </div>
      )}

      {remoteChange && (
        <div role="status" className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-3 text-xs text-sky-900 dark:text-sky-100">
          <T source="This booking changed elsewhere while you were editing. Your draft is preserved; saving without reloading will be checked against the version you reviewed." />
        </div>
      )}


      {/* PENDING APPROVAL SUMMARY (Partner Submitted Revisions) */}
      {detail.approvalStatus === "RESUBMITTED" && !bookingClosed && !cancellationPending && (
        <div
          role="status"
          className="rounded-2xl border-2 border-[#d4af37]/60 bg-gradient-to-br from-[#d4af37]/15 via-[#d4af37]/5 to-transparent p-4 sm:p-5 text-sm shadow-xs space-y-3.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#d4af37]/25 pb-3">
            <div className="flex items-start gap-3">
              <div className="size-9 rounded-xl bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center shrink-0 border border-[#d4af37]/30 shadow-2xs">
                <Clock className="size-4.5" />
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-base text-foreground tracking-tight">
                    <T source={isAdmin ? "Partner Submitted Revisions" : "Changes Waiting for Admin Approval"} />
                  </h3>
                  <span className="rounded-full bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30 px-2.5 py-0.5 text-xs font-semibold">
                    <T source="Pending Review" />
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {detail.latestPartnerUpdate?.createdAt ? (
                    detail.latestPartnerUpdate.actorName ? (
                      <T
                        source="Submitted by {name} on {date} · Currently under review by Platform Admin"
                        values={{
                          name: detail.latestPartnerUpdate.actorName,
                          date: uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(detail.latestPartnerUpdate.createdAt)),
                        }}
                      />
                    ) : (
                      <T
                        source="Submitted on {date} · Currently under review by Platform Admin"
                        values={{
                          date: uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(detail.latestPartnerUpdate.createdAt)),
                        }}
                      />
                    )
                  ) : (
                    <T source="Changes submitted by partner are awaiting review and approval by Platform Admin." />
                  )}
                </p>
              </div>
            </div>
            {onOpenChanges && (
              <Button
                size="sm"
                variant="outline"
                onClick={onOpenChanges}
                className="gap-1.5 border-[#d4af37]/40 hover:bg-[#d4af37]/10 text-xs font-semibold rounded-xl cursor-pointer h-8"
              >
                <PencilLine className="size-3.5 text-[#d4af37]" />
                <T source={isAdmin ? "Review in Approvals" : "Edit changes"} />
              </Button>
            )}
          </div>

          {/* Partner note/reason */}
          {detail.latestPartnerUpdate?.reason && (
            <div className="rounded-xl border border-[#d4af37]/30 bg-background/80 p-3 text-xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <MessageSquareText className="size-3 text-[#d4af37]" />
                <T source="Partner note / reason" />
              </span>
              <p className="text-foreground font-medium whitespace-pre-wrap">
                {detail.latestPartnerUpdate.reason}
              </p>
            </div>
          )}

          {/* Changed fields summary */}
          {partnerChanges.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Pencil className="size-3 text-[#d4af37]" />
                <T source="Changed booking fields ({count})" values={{ count: partnerChanges.length }} />
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                {partnerChanges.map((change) => {
                  const isExtraService = change.key === "extraServices";
                  return (
                    <div
                      key={change.key}
                      className={cn(
                        "rounded-xl border p-2.5 space-y-1 shadow-2xs",
                        isExtraService
                          ? "col-span-1 sm:col-span-2 border-emerald-500/40 bg-emerald-500/[0.04]"
                          : "border-border/70 bg-card/90"
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-muted-foreground block truncate">
                          {translateUi(change.label)}
                        </span>
                        {isExtraService && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded-md">
                            <Sparkles className="size-2.5" />
                            <T source="Extra service" />
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                        <span className="line-through text-muted-foreground">
                          {formatPartnerFieldDisplay(change.key, change.before, translateUi)}
                        </span>
                        <ArrowRight className="size-3 text-[#d4af37] shrink-0" />
                        <span className={cn(isExtraService ? "text-emerald-700 dark:text-emerald-300 font-bold" : "text-foreground font-bold")}>
                          {formatPartnerFieldDisplay(change.key, change.after, translateUi)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {detail.hasPendingAmendment && detail.approvalStatus !== "RESUBMITTED" && !bookingClosed && !cancellationPending && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300/40 bg-sky-50 p-3.5 text-xs sm:text-sm text-sky-950 dark:bg-sky-950/25 dark:text-sky-100"
        >
          <p>
            <T
              source={
                isAdmin
                  ? "Edited by partner — Awaiting review. Review the latest requested changes in Approval Queue."
                  : "An amendment is awaiting approval. These are the confirmed details; edit the requested changes to update the proposal."
              }
            />
          </p>
          {onOpenChanges && (
            <Button size="sm" variant="outline" onClick={onOpenChanges} className="h-7 text-xs">
              <T source={isAdmin ? "Review requested changes" : "Edit requested changes"} />
            </Button>
          )}
        </div>
      )}

      {/* REJECTED BOOKING HERO CARD */}
      {detail.approvalStatus === "REJECTED" && (
        <div
          role="status"
          className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.04] p-4 sm:p-5 text-sm shadow-2xs space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="size-9 rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300 grid place-items-center shrink-0 border border-rose-500/20">
              <XCircle className="size-4.5" />
            </div>
            <div className="space-y-1 flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-foreground tracking-tight">
                  <T source="Booking Rejected" />
                </h3>
                <span className="rounded-full bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20 px-2.5 py-0.5 text-xs font-semibold">
                  <T source="Rejected by Platform Admin" />
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                <T source="This reservation was rejected and closed. Any held capacity or inventory holds have been released." />
              </p>
            </div>
          </div>
          {rejectionReason && (
            <div className="rounded-xl border border-rose-500/20 bg-background/80 p-3 text-xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertCircle className="size-3" />
                <T source="Rejection Reason" />
              </span>
              <p className="text-foreground font-medium whitespace-pre-wrap leading-relaxed">
                {rejectionReason}
              </p>
            </div>
          )}
        </div>
      )}

      {/* WITHDRAWN BOOKING HERO CARD */}
      {detail.approvalStatus === "WITHDRAWN" && (
        <div
          role="status"
          className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.04] p-4 sm:p-5 text-sm shadow-2xs space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="size-9 rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300 grid place-items-center shrink-0 border border-rose-500/20">
              <RotateCcw className="size-4.5" />
            </div>
            <div className="space-y-1 flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-foreground tracking-tight">
                  <T source="Booking Withdrawn" />
                </h3>
                <span className="rounded-full bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20 px-2.5 py-0.5 text-xs font-semibold">
                  {isWithdrawnByAdmin ? (
                    <T source="Withdrawn by Admin" />
                  ) : (
                    <T source="Withdrawn by Partner" />
                  )}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {isWithdrawnByAdmin ? (
                  <T source="This reservation was withdrawn before final administrative confirmation." />
                ) : (
                  <T source="This reservation was withdrawn by the partner before final administrative confirmation." />
                )}
              </p>
            </div>
          </div>
          {withdrawalReason && (
            <div className="rounded-xl border border-rose-500/20 bg-background/80 p-3 text-xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <MessageSquareText className="size-3" />
                <T source="Withdrawal Reason" />
              </span>
              <p className="text-foreground font-medium whitespace-pre-wrap leading-relaxed">
                {withdrawalReason}
              </p>
            </div>
          )}
        </div>
      )}

      {/* 2. UNIFIED CANCELLATION & EXCEPTION HERO CARD */}
      {hasCancellation && (
        cancellationStatus === "REJECTED" ? (
          <div
            id="booking-cancellation-notice"
            className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 text-xs shadow-2xs scroll-mt-14"
          >
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 grid place-items-center shrink-0 border border-emerald-500/20">
                <CheckCircle2 className="size-4.5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-foreground text-sm">
                    <T source="Active Reservation" />
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-muted text-muted-foreground border">
                    <T source={cancellationWithdrawn ? "Cancellation request withdrawn" : "Cancellation Request Rejected"} />
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  <T
                    source={
                      cancellationWithdrawn
                        ? "The cancellation request was withdrawn. This booking remains confirmed."
                        : "A previous cancellation request was rejected by admin. This booking is confirmed, active, and valid for service."
                    }
                  />
                </p>
              </div>
            </div>

            {onOpenCancellation && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenCancellation}
                className="text-xs h-7.5 gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer rounded-xl"
              >
                <RotateCcw className="size-3" />
                <span><T source="View Request History" /></span>
              </Button>
            )}
          </div>
        ) : (
          <div
            id="booking-cancellation-notice"
            data-testid="booking-readonly-notice"
            role="status"
            className={cn(
              "rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-2xs transition-all scroll-mt-14 border-s-4 bg-card/70 backdrop-blur-xs",
              isNoShow
                ? "border-border/80 border-s-purple-500 bg-linear-to-b from-purple-500/[0.03] to-card/70"
                : cancellationStatus === "PENDING"
                ? "border-border/80 border-s-amber-500 bg-linear-to-b from-amber-500/[0.03] to-card/70"
                : "border-border/80 border-s-rose-500 bg-linear-to-b from-rose-500/[0.03] to-card/70"
            )}
          >
            {/* Header: Title, Status, and Single Clear Primary Action */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    "size-8 rounded-xl grid place-items-center shrink-0 border",
                    isNoShow
                      ? "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/25"
                      : cancellationStatus === "PENDING"
                      ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                      : "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25"
                  )}
                >
                  {isNoShow ? (
                    <AlertCircle className="size-4" />
                  ) : cancellationStatus === "PENDING" ? (
                    <Clock className="size-4" />
                  ) : (
                    <XCircle className="size-4" />
                  )}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-bold text-sm tracking-tight text-foreground">
                      {isNoShow ? (
                        <T source="Cancellation notice" />
                      ) : isPartiallyCancelled ? (
                        <T source="Partial Party Cancellation" />
                      ) : cancellationStatus === "PENDING" ? (
                        <T source="Cancellation Request Pending" />
                      ) : (
                        <T source="Cancellation Notice" />
                      )}
                    </h4>
                    <span
                      className={cn(
                        "text-[10px] font-semibold px-2 py-0.5 rounded-full tracking-wide border",
                        isNoShow
                          ? "bg-purple-500/10 text-purple-800 dark:text-purple-200 border-purple-500/25"
                          : cancellationStatus === "PENDING"
                          ? "bg-amber-500/10 text-amber-900 dark:text-amber-200 border-amber-500/25"
                          : isPartiallyCancelled
                          ? "bg-rose-500/10 text-rose-800 dark:text-rose-200 border-rose-500/25"
                          : cancellationApproved || bookingClosed
                          ? "bg-rose-500/10 text-rose-800 dark:text-rose-200 border-rose-500/25"
                          : "bg-muted text-muted-foreground border-border/60"
                      )}
                    >
                      {isNoShow
                        ? translateUi("Cancellation recorded")
                        : cancellationStatus === "PENDING"
                        ? translateUi("Awaiting Admin Decision")
                        : isPartiallyCancelled
                        ? translateUi("Partial cancellation approved")
                        : cancellationApproved || bookingClosed
                        ? translateUi("Cancellation Approved")
                        : translateUi("Cancellation Rejected")}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5">
                    {cancellationPending && !bookingClosed ? (
                      <T source="Both Admin and Partner can view details. Booking is read-only until resolved." />
                    ) : null}
                    {exceptionCase?.requestedAt && (
                      <span className="flex items-center gap-1">
                        <Clock className="size-3 text-muted-foreground/70" />
                        <T
                          source="Requested on {date}"
                          values={{ date: uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(exceptionCase.requestedAt)) }}
                        />
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {detail?.canRequestRestoration && !detail?.hasPendingRestoration && onOpenRestoration && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenRestoration}
                  className="text-xs h-8 px-3 gap-1.5 rounded-xl border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 font-semibold transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="size-3.5 text-amber-600 dark:text-amber-400" />
                  <T source="Request guest restoration" />
                </Button>
              )}
              {showCancellationAction && onOpenCancellation && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenCancellation}
                  className="text-xs h-8 px-3.5 gap-1.5 rounded-xl border-border/80 hover:bg-muted/60 hover:text-foreground font-semibold transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="size-3 text-muted-foreground" />
                  <span>
                    {canDecideFees ? (
                      <T source="Decide Cancellation Fees" />
                    ) : canManagePending ? (
                      <T source="Manage Cancellation Request" />
                    ) : (
                      <T source="Cancel Remaining Guests" />
                    )}
                  </span>
                </Button>
              )}
            </div>

            {/* Context: Reason & Travelers Affected */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5 flex items-start gap-2.5 min-w-0">
                <FileText className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                    <T source="Cancellation Reason" />
                  </span>
                  <p className="font-medium text-foreground text-xs leading-snug break-words">
                    {exceptionCase?.requestNote || translateUi("Partner requested cancellation.")}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5 flex items-start gap-2.5 min-w-0">
                <Users className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                      <T source="Travelers Affected" />
                    </span>
                    <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border/50">
                      {cancellationPending ? (
                        <T source="Pending approval" />
                      ) : isEntireParty ? (
                        <T source="Entire party" />
                      ) : (
                        <T source="Partial party" />
                      )}
                    </span>
                  </div>
                  <p className="font-semibold text-foreground text-xs leading-snug">
                    {isEntireParty ? (
                      <T source="All {count} guests cancelled" values={{ count: passengerTotal }} />
                    ) : (
                      <span>
                        {cancelledAdults > 0 ? (
                          <T source="{count} Adults Cancelled" values={{ count: cancelledAdults }} />
                        ) : null}
                        {cancelledChildren > 0 ? (
                          <span>{cancelledAdults > 0 ? " · " : ""}<T source="{count} Children Cancelled" values={{ count: cancelledChildren }} /></span>
                        ) : null}
                        {cancelledInfants > 0 ? (
                          <span>{(cancelledAdults > 0 || cancelledChildren > 0) ? " · " : ""}<T source="{count} Infants Cancelled" values={{ count: cancelledInfants }} /></span>
                        ) : null}
                        {cancelledTotal === 0 ? (
                          <T source="Partial party" />
                        ) : null}
                      </span>
                    )}
                  </p>
                  <span className="text-[11px] text-muted-foreground block truncate">
                    {cancellationPending ? (
                      <T source="Travelers remain booked until this request is approved." />
                    ) : isEntireParty ? (
                      <T source="No active travelers remaining" />
                    ) : (
                      <T source="{count} remaining travelers active on tour" values={{ count: passengerTotal }} />
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Financial Settlement Summary */}
            {(() => {
              const hasRecordedRefund = Boolean(
                (detail.exceptionStatus === "CANCELLED" || isEntireParty) &&
                Boolean((detail as any).financialPostedAt)
              );
              const fpCollected =
                (detail as any).actualFpCollectionAmount ??
                (detail.customerCollectionMode === "FOURTH_PIRAMIDA" ? detail.expectedFpCollectionAmount : null);
              return (
                <CancellationFinancialStrip
                  tourAmount={affectedEntitlement}
                  feeAmount={effectiveFee}
                  refundAmount={estimatedRefund}
                  currency={currency}
                  policyFee={proposedFee}
                  isPending={cancellationPending}
                  hasRecordedRefund={hasRecordedRefund}
                  isPartial={isPartiallyCancelled}
                  fpCollectedAmount={fpCollected}
                  originalBookingTotal={detail.commercialSnapshot?.settlementAmount ?? null}
                  tourTooltip={
                    isPartiallyCancelled
                      ? translateUi("Calculated from the cancelled guests' share of the booking. Per-booking add-ons or already used extras stay in the active total.")
                      : undefined
                  }
                />
              );
            })()}

            {/* Smart De-duplicated Admin Decision Notes */}
            {Boolean(
              exceptionCase?.decisionReason?.trim() &&
                exceptionCase.decisionReason.trim() !== (exceptionCase?.requestNote ?? "").trim()
            ) && (
              <div className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-background/60 p-3 text-xs shadow-2xs">
                <MessageSquareText className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                    <T source="Admin Decision Notes" />
                  </span>
                  <p className="font-medium text-foreground leading-relaxed break-words">
                    {exceptionCase?.decisionReason}
                  </p>
                </div>
              </div>
            )}
          </div>
        )
      )}

      {/* Standalone read-only notice ONLY if there was NO cancellation hero card above */}
      {!hasCancellation && (cancellationPending || bookingClosed) && (
        <div
          data-testid="booking-readonly-notice"
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-foreground">
              <T source={cancellationPending ? "Cancellation pending · booking is read-only" : "Booking closed · read-only"} />
            </p>
            <p className="text-muted-foreground text-[11px]">
              <T
                source={
                  cancellationPending
                    ? "Both Admin and Partner can view details. Withdraw or resolve the cancellation request before making changes."
                    : "This booking is closed. Details, documents and price history remain available to view."
                }
              />
            </p>
          </div>
          {cancellationPending && onOpenCancellation && (
            <Button type="button" size="sm" variant="outline" onClick={onOpenCancellation} className="h-7 text-xs">
              <T source="Manage cancellation request" />
            </Button>
          )}
        </div>
      )}

      {/* 3. UNIFIED BOOKING OPERATIONS DOSSIER (ONE CLEAN MODERN MASTER CARD) */}
      <div className="rounded-2xl border border-border/80 bg-card shadow-xs overflow-hidden divide-y divide-border/60 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150">
        {/* A. REQUIREMENTS & MISSING ACTIONS (Amber Warning Header, if applicable) */}
        {!cancellationPending &&
          detail.approvalStatus === "CONFIRMED" &&
          !["CANCELLED", "NO_SHOW"].includes(detail.exceptionStatus ?? "NONE") && (
            <BookingRequirementsPanel
              key={`${base}:${bookingId}`}
              base={base}
              bookingId={bookingId}
              refreshKey={refreshKey + liveRevision}
              onChanged={refresh}
              cancellationPending={cancellationPending}
              embedded={true}
              onEditHotel={() => {
                if (detail.hasPendingAmendment || !isAdmin) onOpenChanges?.();
                else beginPickupEdit("hotel");
              }}
              onEditRoom={() => {
                if (detail.hasPendingAmendment || !isAdmin) onOpenChanges?.();
                else beginPickupEdit("room");
              }}
              onOpenDocuments={() => {
                const el = document.getElementById("booking-document-upload") ?? document.getElementById("booking-document-upload-section");
                if (el) {
                  el.scrollIntoView({ behavior: "smooth", block: "center" });
                  el.classList.add("ring-2", "ring-primary/60", "ring-offset-2", "transition-all", "duration-500");
                  setTimeout(() => {
                    el.classList.remove("ring-2", "ring-primary/60", "ring-offset-2");
                  }, 2000);
                }
              }}
            />
          )}

        {/* B. TOUR LOGISTICS (Pickup Arrangement + Hotel & Room) */}
        <BookingPickupSummary
          base={base}
          bookingId={bookingId}
          initial={detail}
          closed={bookingClosed}
          embedded={true}
        >
          {accommodationContent}
        </BookingPickupSummary>

        {/* C. TRAVELERS & PARTY MANIFEST */}
        <div
          data-testid="booking-travelers-breakdown"
          className="p-3.5 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-3">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-primary" />
              <h4 className="font-semibold text-xs sm:text-sm text-foreground tracking-tight">
                <T source="Travelers & Party Manifest" />
              </h4>
            </div>
            <span className="text-xs font-bold text-foreground bg-muted/70 border border-border/60 px-2.5 py-0.5 rounded-full">
              {passengerTotal} <T source="Total Guests" />
            </span>
          </div>

          {/* Lead Guest & Contact Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="space-y-1 min-w-0 rounded-xl bg-muted/20 border border-border/40 p-3">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block font-bold">
                <T source="Lead Traveler" />
              </span>
              <p className="font-bold text-foreground text-sm truncate">{detail.leadGuestName || "—"}</p>
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground pt-0.5">
                <span><T source="Language" />:</span>
                <span className="font-semibold text-foreground">
                  {new Intl.DisplayNames([currentUiLocale()], { type: "language" }).of(detail.guestLanguageCode ?? "en")}
                </span>
              </div>
            </div>

            <div className="space-y-1 min-w-0 rounded-xl bg-muted/20 border border-border/40 p-3">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block font-bold">
                <T source="WhatsApp & Contact" />
              </span>
              {detail.leadGuestPhone ? (
                <div className="flex items-center gap-2 pt-0.5">
                  <a
                    href={`https://wa.me/${detail.leadGuestPhone.replace(/[^\d+]/g, "").replace(/^\+/, "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    title={translateUi("Open WhatsApp chat")}
                  >
                    <MessageSquare className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-mono">{detail.leadGuestPhone}</span>
                  </a>
                </div>
              ) : (
                <p className="text-muted-foreground italic text-xs pt-0.5"><T source="No phone provided" /></p>
              )}
            </div>
          </div>

          {/* Headcount segmented grid */}
          <div className="grid grid-cols-3 gap-2.5 text-center pt-1">
            <div className="rounded-xl bg-card border border-border/70 p-3 shadow-2xs space-y-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                <T source="Adults" />
              </span>
              <span className="text-xl sm:text-2xl font-black text-foreground tabular-nums font-mono block leading-none">{detail.adultCount}</span>
              <span className="text-[10px] text-muted-foreground block font-medium"><T source="Adult rate" /></span>
            </div>
            <div className="rounded-xl bg-card border border-border/70 p-3 shadow-2xs space-y-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                <T source="Children" />
              </span>
              <span className="text-xl sm:text-2xl font-black text-foreground tabular-nums font-mono block leading-none">{detail.childCount}</span>
              {detail.childCount > 0 &&
                detail.passengers.some((p) => p.ageYears !== undefined && p.ageYears !== null) ? (
                  <span className="text-[10px] text-muted-foreground block font-mono font-semibold">
                    <T source="Ages:" />{" "}
                    {detail.passengers
                      .filter((p) => p.ageYears !== undefined && p.ageYears !== null)
                      .map((p) => p.ageYears)
                      .join(", ")}
                  </span>
                ) : (
                  <span className="text-[10px] text-muted-foreground block font-medium"><T source="Child rate" /></span>
                )}
            </div>
            <div className="rounded-xl bg-card border border-border/70 p-3 shadow-2xs space-y-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                <T source="Infants" />
              </span>
              <span className="text-xl sm:text-2xl font-black text-foreground tabular-nums font-mono block leading-none">{detail.infantCount}</span>
              <span className="text-[10px] text-muted-foreground block font-medium"><T source="Infant rate" /></span>
            </div>
          </div>

          {/* Detailed Passenger Roster (when passenger records exist) */}
          {detail.passengers && detail.passengers.length > 0 && detail.passengers.some((p) => Boolean(p.name || p.passportNumber || p.identityNumber)) && (
            <div className="rounded-xl border border-border/70 overflow-hidden bg-card/60 shadow-2xs mt-3">
              <div className="bg-muted/50 px-3.5 py-2 border-b border-border/60 text-xs font-semibold flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-foreground">
                  <Users className="size-3.5 text-primary" />
                  <T source="Passenger Roster & Identity" />
                </span>
                <span className="text-[11px] font-medium text-muted-foreground">
                  {detail.passengers.length} <T source="registered" />
                </span>
              </div>
              <div className="divide-y divide-border/40 text-xs">
                {detail.passengers.map((p, idx) => (
                  <div key={idx} className="p-3 flex items-center justify-between gap-3 hover:bg-muted/20 transition-colors">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="size-6 rounded-full bg-muted text-[11px] font-bold text-muted-foreground grid place-items-center shrink-0">
                        {p.ordinal ?? idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">
                          {p.name || <T source={"{value0} #{value1}"} values={{ value0: (translateUi("Guest")), value1: (idx + 1) }} />}
                        </p>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground pt-0.5">
                          {p.ageYears !== undefined && p.ageYears !== null && (
                            <span><T source="Age: {years}" values={{ years: p.ageYears }} /></span>
                          )}
                          {p.nationality && <span>· {p.nationality}</span>}
                        </div>
                      </div>
                    </div>
                    {(p.passportNumber || p.identityNumber) && (
                      <div className="text-end shrink-0">
                        <span className="text-[10px] uppercase text-muted-foreground block font-mono font-medium">
                          {p.passportNumber ? translateUi("Passport") : translateUi("ID")}
                        </span>
                        <span className="font-mono text-xs font-bold text-foreground">
                          {p.passportNumber || p.identityNumber}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notes & Special Requests Box */}
          {detail.notes && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-3 space-y-1 text-xs mt-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <FileText className="size-3" />
                <T source="Special Requests & Notes" />
              </span>
              <p className="whitespace-pre-wrap break-words text-foreground font-medium leading-relaxed">
                {detail.notes}
              </p>
            </div>
          )}

          {/* Operational Tags */}
          {((detail.tagIds && detail.tagIds.length > 0) || (detail.customTags && detail.customTags.length > 0)) && (
            <div className="pt-2.5 border-t border-border/60 flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider me-1 flex items-center gap-1">
                <Tag className="size-3" />
                <T source="Tags" />:
              </span>
              {detail.tagIds?.map((id) => (
                <span key={id} className="text-[11px] px-2.5 py-0.5 rounded-full bg-muted border border-border/80 font-medium text-foreground">
                  {translateUi(formatTagDisplay(tags.find((tag) => tag.id === id)?.label ?? "Tag"))}
                </span>
              ))}
              {detail.customTags?.map((ct) => (
                <span key={ct} className="text-[11px] px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium">
                  {ct}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* D. REQUIRED DOCUMENTS (Only when this tour has document requirements) */}
        {hasDocRequirements && !bookingClosed && (
          <div id="booking-document-upload-section" className="p-3.5 sm:p-5 space-y-3.5">
            <Can permission="bookings.documents">
              <BookingDocumentsWorkspace
                base={base}
                bookingId={bookingId}
                initialContext={docContext ?? undefined}
                refreshKey={refreshKey + liveRevision}
                onChanged={refresh}
                hideMissingAlert={true}
              />
            </Can>
          </div>
        )}
      </div>

      {/* 6. GLOBAL SECTIONS */}
      <BookingPriceReceipt
        base={base}
        bookingId={bookingId}
        refreshKey={refreshKey + liveRevision}
        cancellationContext={{
          isPartiallyCancelled,
          isFullyCancelled: Boolean(
            detail.exceptionStatus === "CANCELLED" ||
            detail.exceptionStatus === "NO_SHOW" ||
            (bookingClosed && passengerTotal === 0)
          ),
          isCompleted: detail.completionStatus === "COMPLETED" || Boolean((detail as any).financialPostedAt),
          activeAdults: detail.adultCount,
          activeChildren: detail.childCount,
          activeInfants: detail.infantCount,
          cancelledAdults,
          cancelledChildren,
          cancelledInfants,
        }}
      />
      <BookingWalletSummary base={base} bookingId={bookingId} refreshKey={refreshKey + liveRevision} />

      <details onToggle={event => { if (event.currentTarget.open) setActivityOpened(true); }}
        className="group min-w-0 rounded-2xl border border-border/70 bg-card/60 p-3.5 transition-colors shadow-2xs">
        <summary
          data-booking-activity-toggle
          className="flex cursor-pointer list-none items-center justify-between rounded-xl py-1 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-muted text-muted-foreground group-open:bg-primary/10 group-open:text-primary transition-colors">
              <History className="size-4" />
            </div>
            <span><T source="Booking activity" /></span>
          </div>
          <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <div className="mt-3 pt-3 border-t border-border/50">
          {activityOpened && <BookingActivityPanel key={`${bookingId}:${refreshKey}`} base={`${base}/submitted`} bookingId={bookingId} hideHeader />}
        </div>
      </details>
    </div>
  );
}
