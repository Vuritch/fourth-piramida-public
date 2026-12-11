"use client";
import dynamic from "next/dynamic";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { useCan, Can } from "@/components/access-provider";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, apiFetch, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { hoursToMinutes, minutesToHours } from "@/lib/tour-hours";
import { LocalizedCode, localizedCode } from "@/components/localized-code";
import { T, useT } from "@/components/localization-provider";

import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  Eye,
  EyeOff,
  FileCheck,
  FileText,
  Image as ImageIcon,
  Languages,
  Layers,
  LoaderCircle,
  Lock,
  MapPin,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  Timer,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/access-button";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { useConfirm } from "@/components/confirmation-provider";
import { Input } from "@/components/ui/input";
import { EditorDialog, EditorSection } from "@/components/editor-dialog";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { reportFormError, type FieldErrorRule } from "@/lib/form-error-feedback";
import { cn } from "@/lib/utils";

const PRODUCT_FIELD_RULES: readonly FieldErrorRule[] = [
  { pattern: /name|title/i, selector: "#basics-name", section: 1 },
  { pattern: /code/i, selector: "#basics-code", section: 1 },
  { pattern: /category/i, selector: "#basics-category", section: 1 },
  { pattern: /location/i, selector: "#basics-location", section: 1 },
  { pattern: /duration/i, selector: "#basics-duration", section: 1 },
  { pattern: /cutoff/i, selector: "#basics-cutoff", section: 1 },
  { pattern: /booking unit/i, selector: "#basics-booking-unit", section: 1 },
  { pattern: /cover/i, selector: "#details-media", section: 2 },
  { pattern: /photo|image|gallery/i, selector: "#details-media", section: 2 },
  { pattern: /story|description|summary/i, selector: "#details-content", section: 3 },
  { pattern: /price|rate|usd|amount/i, selector: "#pricing-rates", section: 4 },
  { pattern: /extra|addon/i, selector: "#pricing-extras", section: "extras" as unknown as number },
  { pattern: /option|choice/i, selector: "#pricing-options", section: 5 },
  { pattern: /season|schedule|departure|availability/i, selector: "#product-availability-form", section: 7 },
  { pattern: /guide|language/i, selector: "#policies-guides", section: 13 },
  { pattern: /access|partner/i, selector: "#policies-access", section: 10 },
  { pattern: /document/i, selector: "#policies-documents", section: 11 },
  { pattern: /tag/i, selector: "#policies-tags", section: 12 },
];

import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";
import type { FixSection } from "./partner-preview-drawer";

function EditorSectionLoading() {
  return <TabLoadingSkeleton type="general" />;
}

const ProductContentManagement = dynamic(() => import("./product-content-management").then(module => module.ProductContentManagement), { loading: EditorSectionLoading });
const ProductMediaManagement = dynamic(() => import("./product-media-management").then(module => module.ProductMediaManagement), { loading: EditorSectionLoading });
const ProductPricingManagement = dynamic(() => import("./product-pricing-management").then(module => module.ProductPricingManagement), { loading: EditorSectionLoading });
const ProductExtraServicesManagement = dynamic(() => import("./product-extra-services-management").then(module => module.ProductExtraServicesManagement), { loading: EditorSectionLoading });
const ProductOptionsManagement = dynamic(() => import("./product-options-management").then(module => module.ProductOptionsManagement), { loading: EditorSectionLoading });
const ProductAgeBandManagement = dynamic(() => import("./product-age-band-management").then(module => module.ProductAgeBandManagement), { loading: EditorSectionLoading });
const ProductAvailabilityManagement = dynamic(() => import("./product-availability-management").then(module => module.ProductAvailabilityManagement), { loading: EditorSectionLoading });
const ProductPartnerAccessManagement = dynamic(() => import("./product-partner-access-management").then(module => module.ProductPartnerAccessManagement), { loading: EditorSectionLoading });
const ProductGuideSettings = dynamic(() => import("./product-guide-settings").then(module => module.ProductGuideSettings), { loading: EditorSectionLoading });
const ProductDocumentRequirementManagement = dynamic(() => import("./product-document-requirement-management").then(module => module.ProductDocumentRequirementManagement), { loading: EditorSectionLoading });
const ProductExceptionRuleManagement = dynamic(() => import("./product-exception-rule-management").then(module => module.ProductExceptionRuleManagement), { loading: EditorSectionLoading });
const BookingTagManagement = dynamic(() => import("./booking-tag-management").then(module => module.BookingTagManagement), { loading: EditorSectionLoading });
const PartnerPreviewDrawer = dynamic(() => import("./partner-preview-drawer").then(module => module.PartnerPreviewDrawer));

type ProductStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "UNPUBLISHED"
  | "ARCHIVED";

type BookingUnit = "PER_PERSON" | "PER_VEHICLE" | "PER_GROUP" | "MIXED";

type Category = Readonly<{
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}>;

type Product = Readonly<{
  localizedName?: string;
  id: string;
  code: string;
  name: string;
  categoryId: string;
  category: Category;
  serviceLocation: string;
  bookingUnit: BookingUnit;
  status: ProductStatus;
  hidePriceOnLanding?: boolean;
  bookingCutoffMinutes: number | null;
  durationMinutes: number | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;
export type ProductEditorInitialData = Readonly<{ product: Product; categories: readonly Category[] }>;
export type ProductEditorRead = Promise<
  { data: { product: Product | null; categories: readonly Category[] } } | { error: unknown }
>;

type ProductReadinessBlocker = Readonly<{
  code: string;
  section:
    | "basics"
    | "content"
    | "pricing"
    | "media"
    | "ageRules"
    | "options"
    | "availability";
  message: string;
  locale?: string;
  chargeUnit?: string;
}>;

type ProductReadiness = Readonly<{
  productId: string;
  readyToPublish: boolean;
  blockers: readonly ProductReadinessBlocker[];
  warnings?: readonly ProductReadinessBlocker[];
}>;

function statusBadge(status: ProductStatus) {
  switch (status) {
    case "PUBLISHED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <StatusBeacon status="emerald" size="sm" /><T source={"Published"} />
        </span>
      );
    case "ARCHIVED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
          <span className="size-1.5 rounded-full bg-muted-foreground/60" /><T source={"Archived"} />
        </span>
      );
    case "UNPUBLISHED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <StatusBeacon status="rose" size="sm" ping={false} /><T source={"Unpublished"} />
        </span>
      );
    case "DRAFT":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground border border-border">
          <StatusBeacon status="gold" size="sm" ping={false} /><T source={"Draft"} />
        </span>
      );
  }
}

function toCodeSlug(text: string): string {
  const cleaned = text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s_-]/g, "")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);

  if (!cleaned) {
    return "";
  }
  // Must start with an uppercase letter
  if (/^[0-9_-]/.test(cleaned)) {
    return `TOUR_${cleaned}`.slice(0, 50);
  }
  return cleaned;
}

export type ProductEditorSection =
  | "basics"
  | "media"
  | "content"
  | "pricing"
  | "extras"
  | "options"
  | "schedule"
  | "ageRules"
  | "guides"
  | "access"
  | "documents"
  | "tags"
  | "publish"
  | "preview"
  | "cutoff"
  | "capacity"
  | "cancellation";

export function ProductDialog({
  productId,
  onExit,
  onProductUpdated,
  initialSection,
  initialGroupId,
  initialData,
  initialRead,
}: Readonly<{
  productId: string;
  onExit: () => void;
  onProductUpdated?: () => void;
  initialSection?: ProductEditorSection | undefined;
  initialGroupId?: string | undefined;
  initialData?: ProductEditorInitialData | undefined;
  initialRead?: ProductEditorRead | undefined;
}>) {
  const translateUi = useT();
  const confirm = useConfirm();
  const canPricing = useCan("tours.pricing");
  const isInitialNew = productId === "new";
  const [activeProductId, setActiveProductId] = useState<string | null>(
    isInitialNew ? null : productId,
  );

  const initialConfig = useMemo(() => {
    if (isInitialNew || !initialSection) {
      return { tab: 0, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: true, step2: false, step3: false };
    }
    if (initialSection === "publish") {
      return { tab: 4, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: true, step2: false, step3: false };
    }
    if (initialSection === "capacity" || initialSection === "schedule") {
      return { tab: 2, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "pricing") {
      return { tab: 1, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "options") {
      return { tab: 1, pricingSubTab: "options" as const, policySubTab: "ageRules" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "extras") {
      return { tab: 1, pricingSubTab: "extras" as const, policySubTab: "ageRules" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "guides") {
      return { tab: 3, pricingSubTab: "rates" as const, policySubTab: "guides" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "access") {
      return { tab: 3, pricingSubTab: "rates" as const, policySubTab: "access" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "documents") {
      return { tab: 3, pricingSubTab: "rates" as const, policySubTab: "documents" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "cancellation" || initialSection === "ageRules") {
      return { tab: 3, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "tags") {
      return { tab: 3, pricingSubTab: "rates" as const, policySubTab: "tags" as const, step1: false, step2: false, step3: false };
    }
    if (initialSection === "media") {
      return { tab: 0, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: false, step2: true, step3: false };
    }
    if (initialSection === "content") {
      return { tab: 0, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: false, step2: false, step3: true };
    }
    return { tab: 0, pricingSubTab: "rates" as const, policySubTab: "ageRules" as const, step1: true, step2: false, step3: false };
  }, [initialSection, isInitialNew]);

  const [activeTab, setActiveTab] = useState(initialConfig.tab);
  const [previewOpen, setPreviewOpen] = useState(!isInitialNew && initialSection === "preview");
  const [visitedTabs, setVisitedTabs] = useState<readonly number[]>(
    initialConfig.tab === 0 ? [0] : [0, initialConfig.tab]
  );

  const [activePolicySubTab, setActivePolicySubTab] = useState<"ageRules" | "guides" | "access" | "documents" | "tags">(initialConfig.policySubTab);
  const [visitedPolicySubTabs, setVisitedPolicySubTabs] = useState<readonly string[]>([initialConfig.policySubTab]);

  const [activePricingSubTab, setActivePricingSubTab] = useState<"rates" | "extras" | "options">(initialConfig.pricingSubTab);
  const [visitedPricingSubTabs, setVisitedPricingSubTabs] = useState<readonly string[]>([initialConfig.pricingSubTab]);

  const [openDetailsSteps, setOpenDetailsSteps] = useState<Record<number, boolean>>({
    1: initialConfig.step1,
    2: initialConfig.step2,
    3: initialConfig.step3,
  });

  const [savingGuides, setSavingGuides] = useState(false);
  const [savingOptions, setSavingOptions] = useState(false);
  const [savingMedia, setSavingMedia] = useState(false);
  const [savingExtras, setSavingExtras] = useState(false);
  const [savingAvailability, setSavingAvailability] = useState(false);
  const basicsFormRef = useRef<HTMLFormElement>(null);
  const navigateAfterBasicsSaveRef = useRef<number | null>(null);
  const sectionRevisions = useRef<Record<string, number>>({});
  const basicsDirty = useRef(false);
  const [dirtySections, setDirtySections] = useState<Record<string, boolean>>({});
  const setSectionDirty = useCallback((section: string, isDirty: boolean) => {
    if (section === "basics") basicsDirty.current = isDirty;
    if (isDirty) {
      sectionRevisions.current[section] = (sectionRevisions.current[section] ?? 0) + 1;
    }
    setDirtySections((prev) => {
      if (!isDirty && !prev[section]) return prev;
      if (isDirty && prev[section]) return prev;
      const next = { ...prev };
      if (isDirty) {
        next[section] = true;
      } else {
        delete next[section];
        delete next["generic"];
      }
      return next;
    });
  }, []);
  const edited = useMemo(() => Object.values(dirtySections).some(Boolean), [dirtySections]);
  const setEdited = useCallback((val: boolean) => {
    if (!val) {
      basicsDirty.current = false;
      setDirtySections({});
    } else {
      setSectionDirty("generic", true);
    }
  }, [setSectionDirty]);

  const resolveSectionFromEvent = useCallback((target: EventTarget | null): string => {
    if (target instanceof HTMLElement) {
      const form = target.closest("form");
      if (form?.id === "product-basics-form") return "basics";
      if (form?.id === "product-cover-media-form") return "media";
      if (form?.id === "product-content-form") return "content";
      if (form?.id === "product-pricing-form") return "pricing";
      if (form?.id === "product-availability-form") return "availability";
      if (form?.id === "product-age-bands-form") return "ageRules";
      if (form?.id === "product-exception-rules-form") return "exceptionRules";
      if (form?.id === "product-guide-settings-form") return "guides";
      if (form?.id === "product-partner-access-form") return "access";
      if (form?.id === "product-document-requirements-form") return "documents";

      const sectionEl = target.closest("[data-section]");
      if (sectionEl) {
        const s = sectionEl.getAttribute("data-section");
        if (s) return s;
      }
    }
    if (activeTab === 0) {
      if (openDetailsSteps[1]) return "basics";
      if (openDetailsSteps[2]) return "media";
      if (openDetailsSteps[3]) return "content";
      return "basics";
    }
    if (activeTab === 1) return activePricingSubTab === "options" ? "options" : activePricingSubTab === "extras" ? "extras" : "pricing";
    if (activeTab === 2) return "availability";
    if (activeTab === 3) return activePolicySubTab;
    return "generic";
  }, [activeTab, openDetailsSteps, activePolicySubTab, activePricingSubTab]);
  const [discardCount, setDiscardCount] = useState(0);

  useEffect(() => {
    if (!edited) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [edited]);

  function toggleDetailsStep(step: number, isOpen: boolean) {
    if (isOpen) {
      setOpenDetailsSteps({
        1: step === 1,
        2: step === 2,
        3: step === 3,
      });
    } else {
      setOpenDetailsSteps((prev) => ({
        ...prev,
        [step]: false,
      }));
    }
  }

  const openTab = useCallback((tab: number) => {
    setActiveTab(tab);
    setVisitedTabs((current) => (current.includes(tab) ? current : [...current, tab]));
  }, []);

  const pendingScrollTargetRef = useRef<{
    selector: string;
    focus: boolean;
    attempts: number;
    timerId?: ReturnType<typeof setTimeout>;
  } | null>(null);

  const tryScrollToPendingTarget = useCallback(() => {
    const pending = pendingScrollTargetRef.current;
    if (!pending) return;

    const el = document.querySelector<HTMLElement>(pending.selector);
    if (!el) {
      if (pending.attempts < 25) {
        pending.attempts++;
        if (pending.timerId) clearTimeout(pending.timerId);
        pending.timerId = setTimeout(tryScrollToPendingTarget, 80);
      } else {
        pendingScrollTargetRef.current = null;
      }
      return;
    }

    // Check if element has layout (if hidden / 0 height, wait for tabpanel or accordion render)
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      if (pending.attempts < 25) {
        pending.attempts++;
        if (pending.timerId) clearTimeout(pending.timerId);
        pending.timerId = setTimeout(tryScrollToPendingTarget, 80);
      } else {
        pendingScrollTargetRef.current = null;
      }
      return;
    }

    if (pending.timerId) clearTimeout(pending.timerId);
    const shouldFocus = pending.focus;
    pendingScrollTargetRef.current = null;

    const scrollContainer = el.closest<HTMLElement>('[data-slot="dialog-body"]') ?? el.closest<HTMLElement>('.overflow-y-auto');
    if (scrollContainer) {
      const containerRect = scrollContainer.getBoundingClientRect();
      const targetScrollTop = scrollContainer.scrollTop + (rect.top - containerRect.top) - (containerRect.height / 2) + (rect.height / 2);
      scrollContainer.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: "smooth",
      });
    } else {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    if (shouldFocus) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
      el.classList.add("ring-2", "ring-primary", "ring-offset-2", "transition-all");
      setTimeout(() => {
        el.classList.remove("ring-2", "ring-primary", "ring-offset-2", "transition-all");
      }, 2200);

      // Reinforce focus after dialog close / unmount transitions (e.g. Radix preview modal unmount)
      setTimeout(() => {
        if (document.activeElement !== el) {
          try {
            el.focus({ preventScroll: true });
          } catch {
            // ignore
          }
        }
      }, 250);
    }
  }, []);

  const openSection = useCallback((section: string | number) => {
    const queueScroll = (selector: string, focus = false) => {
      if (pendingScrollTargetRef.current?.timerId) {
        clearTimeout(pendingScrollTargetRef.current.timerId);
      }
      pendingScrollTargetRef.current = { selector, focus, attempts: 0 };
      tryScrollToPendingTarget();
      setTimeout(tryScrollToPendingTarget, 80);
      setTimeout(tryScrollToPendingTarget, 200);
    };

    if (section === "cutoff") {
      openTab(0);
      setOpenDetailsSteps({ 1: true, 2: false, 3: false });
      queueScroll("#basics-cutoff", true);
    } else if (section === "basics" || section === 1) {
      openTab(0);
      setOpenDetailsSteps({ 1: true, 2: false, 3: false });
      queueScroll("#basics-name, #details-basics", false);
    } else if (section === "media" || section === 2 || section === "photos") {
      openTab(0);
      setOpenDetailsSteps({ 1: false, 2: true, 3: false });
      queueScroll("#details-media", false);
    } else if (section === "content" || section === 3 || section === "story") {
      openTab(0);
      setOpenDetailsSteps({ 1: false, 2: false, 3: true });
      queueScroll("#details-content", false);
    } else if (section === "pricing" || section === 4 || section === "rates") {
      openTab(1);
      setActivePricingSubTab("rates");
      setVisitedPricingSubTabs((prev) => (prev.includes("rates") ? prev : [...prev, "rates"]));
      queueScroll("#pricing-rates", false);
    } else if (section === "extras") {
      openTab(1);
      setActivePricingSubTab("extras");
      setVisitedPricingSubTabs((prev) => (prev.includes("extras") ? prev : [...prev, "extras"]));
      queueScroll("#pricing-extras", false);
    } else if (section === "options" || section === 5) {
      openTab(1);
      setActivePricingSubTab("options");
      setVisitedPricingSubTabs((prev) => (prev.includes("options") ? prev : [...prev, "options"]));
      queueScroll("#pricing-options", false);
    } else if (section === "capacity") {
      openTab(2);
      queueScroll("#product-capacity-field, #product-availability-quick-capacity, #product-availability-capacity, #product-availability-form", true);
    } else if (section === "availability" || section === 7 || section === "schedule") {
      openTab(2);
      queueScroll("#product-availability-form", false);
    } else if (section === "cancellation") {
      openTab(3);
      setActivePolicySubTab("ageRules");
      setVisitedPolicySubTabs((prev) => (prev.includes("ageRules") ? prev : [...prev, "ageRules"]));
      queueScroll("#product-exception-rules-form, #policies-age-rules", true);
    } else if (section === "ageRules" || section === 6) {
      openTab(3);
      setActivePolicySubTab("ageRules");
      setVisitedPolicySubTabs((prev) => (prev.includes("ageRules") ? prev : [...prev, "ageRules"]));
      queueScroll("#policies-age-rules", false);
    } else if (section === "guides" || section === 13) {
      openTab(3);
      setActivePolicySubTab("guides");
      setVisitedPolicySubTabs((prev) => (prev.includes("guides") ? prev : [...prev, "guides"]));
      queueScroll("#policies-guides", false);
    } else if (section === "access" || section === 10) {
      openTab(3);
      setActivePolicySubTab("access");
      setVisitedPolicySubTabs((prev) => (prev.includes("access") ? prev : [...prev, "access"]));
      queueScroll("#policies-access", false);
    } else if (section === "documents" || section === 11) {
      openTab(3);
      setActivePolicySubTab("documents");
      setVisitedPolicySubTabs((prev) => (prev.includes("documents") ? prev : [...prev, "documents"]));
      queueScroll("#policies-documents", true);
    } else if (section === "tags" || section === 12) {
      openTab(3);
      setActivePolicySubTab("tags");
      setVisitedPolicySubTabs((prev) => (prev.includes("tags") ? prev : [...prev, "tags"]));
      queueScroll("#policies-tags", false);
    } else {
      openTab(4);
    }
  }, [openTab, tryScrollToPendingTarget]);

  useEffect(() => {
    if (initialSection) {
      if (initialSection === "preview") {
        setPreviewOpen(true);
      } else {
        openSection(initialSection);
      }
    }
  }, [initialSection, openSection]);

  useEffect(() => {
    if (productId && productId !== "new" && productId !== activeProductId) {
      setActiveProductId(productId);
    }
  }, [productId, activeProductId]);

  const [product, setProduct] = useState<Product | null>(initialData?.product ?? null);
  const [basicName, setBasicName] = useState(initialData?.product.name ?? "");
  const [basicsConflict, setBasicsConflict] = useState(false);
  const [basicsReset, setBasicsReset] = useState(0);
  const [categories, setCategories] = useState<readonly Category[]>(initialData?.categories ?? []);
  const [readiness, setReadiness] = useState<ProductReadiness | null>(null);
  const [readinessRefreshing, setReadinessRefreshing] = useState(false);
  const [readinessError, setReadinessError] = useState(false);
  const [readinessRevision, setReadinessRevision] = useState(0);

  const [loading, setLoading] = useState(!isInitialNew && !initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cutoffError, setCutoffError] = useState<string | null>(null);

  // Auto-slug state for Create Mode
  const [createCode, setCreateCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const fallbackCodeRef = useRef<string | null>(null);
  const [codeTouched, setCodeTouched] = useState(false);
  const [selectedBookingUnit, setSelectedBookingUnit] =
    useState<BookingUnit>("PER_PERSON");
  const [hidePriceOnLanding, setHidePriceOnLanding] = useState(Boolean(initialData?.product.hidePriceOnLanding));

  // Basics save state
  const [savingBasics, setSavingBasics] = useState(false);
  const [publishingBusy, setPublishingBusy] = useState(false);
  const [savingUnified, setSavingUnified] = useState(false);

  // Quick Category Creation Modal State
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryCode, setNewCategoryCode] = useState("");
  const [newCategoryCodeTouched, setNewCategoryCodeTouched] = useState(false);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (!name) return;
    setCreatingCategory(true);
    setCategoryError(null);
    let code = newCategoryCode.trim().toUpperCase();
    if (!code) {
      code = toCodeSlug(name).replaceAll("-", "_") || "CATEGORY_" + crypto.randomUUID().slice(0, 8).toUpperCase();
    }
    if (!code || code.length < 2) {
      setCategoryError(translateUi("Category code must be at least 2 characters."));
      setCreatingCategory(false);
      return;
    }
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(code)) {
      setCategoryError(translateUi("Category code must start with a letter and use only letters, numbers, or underscore."));
      setCreatingCategory(false);
      return;
    }

    try {
      const res = await fetch("/api/platform/catalog/categories", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code,
          name,
          sortOrder: 0,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null) as { message?: string; error?: string } | null;
        throw new Error(err?.message || err?.error || translateUi("Unable to create category"));
      }

      const payload = (await res.json()) as { data: Category };
      setCategories((prev) => [payload.data, ...prev.filter((c) => c.id !== payload.data.id)]);
      setSelectedCategoryId(payload.data.id);
      setEdited(true);
      toast.success(translateUi("Category '{name}' created successfully.", { name: payload.data.name }));
      setCreateCategoryOpen(false);
      setNewCategoryName("");
      setNewCategoryCode("");
      setNewCategoryCodeTouched(false);
    } catch (err) {
      setCategoryError(requestErrorMessage(err, translateUi("Unable to create category")));
    } finally {
      setCreatingCategory(false);
    }
  }

  const loadSequence = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const firstRead = useRef(initialRead);
  const loadProductData = useCallback(async (silent = false) => {
    const sequence = ++loadSequence.current;
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      let product: Product | null;
      let categories: readonly Category[];
      if (firstRead.current) {
        const prepared = await firstRead.current;
        if (sequence !== loadSequence.current || controller.signal.aborted) return;
        firstRead.current = undefined;
        if ("error" in prepared) throw prepared.error;
        ({ product, categories } = prepared.data);
      } else {
        [product, categories] = await Promise.all([
          activeProductId ? apiFetch<Product>(`/api/platform/catalog/products/${encodeURIComponent(activeProductId)}`, { signal: controller.signal }) : null,
          apiFetch<readonly Category[]>("/api/platform/catalog/categories", { signal: controller.signal }),
        ]);
      }
      if (sequence !== loadSequence.current || controller.signal.aborted) return;
      setCategories(categories.filter(category => category.isActive));
      setHidePriceOnLanding(Boolean(product?.hidePriceOnLanding));
      if (product) {
        setProduct(product);
        setBasicName(product.name);
        setSelectedBookingUnit("PER_PERSON");
      }
    } catch (cause) {
      if (!controller.signal.aborted && sequence === loadSequence.current) {
        setError(requestErrorMessage(cause, "Failed to load product."));
      }
    } finally {
      if (sequence === loadSequence.current && !controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [activeProductId]);

  useEffect(() => () => {
    loadSequence.current++;
    loadAbort.current?.abort();
  }, []);

  useEffect(() => {
    if (!initialData || initialData.product.id !== activeProductId) void loadProductData(isInitialNew);
  }, [loadProductData, isInitialNew, initialData, activeProductId]);

  useEffect(() => {
    return () => {
      if (pendingScrollTargetRef.current?.timerId) {
        clearTimeout(pendingScrollTargetRef.current.timerId);
      }
    };
  }, []);

  useEffect(() => {
    if (!loading && product && pendingScrollTargetRef.current) {
      const timer = setTimeout(tryScrollToPendingTarget, 80);
      return () => clearTimeout(timer);
    }
  }, [loading, product, tryScrollToPendingTarget]);

  // Refresh readiness when moving into review step
  useEffect(() => {
    if (activeTab === 4 && activeProductId) {
      let current = true;
      setReadinessRefreshing(true);
      setReadinessError(false);
      void fetch(
        `/api/platform/catalog/products/${encodeURIComponent(activeProductId)}/readiness`,
        {
          cache: "no-store",
        },
      )
        .then((res) => {
          if (!res.ok) throw new Error("Publish checks could not be loaded. Please refresh and try again.");
          return res.json();
        })
        .then((payload: { data: ProductReadiness } | null) => {
          if (current && payload) setReadiness(payload.data);
        })
        .catch(() => {
          if (current) {
            setReadiness(null);
            setReadinessError(true);
          }
        })
        .finally(() => {
          if (current) setReadinessRefreshing(false);
        });
      return () => {
        current = false;
      };
    }
  }, [activeTab, activeProductId, readinessRevision]);

  const triggerValidationError = useCallback((rawMessage: string, target?: { tab?: number; section?: number | string; selector?: string }) => {
    let targetSection = target?.section ?? null;
    let targetSelector = target?.selector ?? null;
    let targetTab = target?.tab ?? activeTab;

    if (!targetSelector) {
      for (const rule of PRODUCT_FIELD_RULES) {
        const matches = typeof rule.pattern === "string"
          ? rawMessage.toLowerCase().includes(rule.pattern.toLowerCase())
          : rule.pattern.test(rawMessage);
        if (matches) {
          targetSelector = rule.selector;
          if (targetSection === null && rule.section !== undefined) {
            targetSection = rule.section;
          }
          break;
        }
      }
    }

    if (targetSection !== null && targetSection !== undefined) {
      openSection(targetSection);
    } else if (targetTab !== activeTab) {
      openTab(targetTab);
    }

    const translatedMessage = translateUi(rawMessage);
    setError(translatedMessage);
    if (targetSelector === "#basics-cutoff") setCutoffError(rawMessage);

    reportFormError({
      error: rawMessage,
      translate: translateUi,
      title: translateUi("Validation error"),
      targetSelector,
      targetSection: typeof targetSection === "number" ? targetSection : null,
      openSection,
      fieldRules: PRODUCT_FIELD_RULES,
      showAction: true,
    });
  }, [activeTab, openSection, translateUi]);

  // Handle Save in Basics (both Create Mode and Edit Mode)
  // The browser still checks the fields (same rules as before); this only swaps its grey bubble for the app's themed message.
  const invalidShownRef = useRef(false);
  function handleBasicsInvalid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalidShownRef.current) return;
    invalidShownRef.current = true;
    window.setTimeout(() => { invalidShownRef.current = false; }, 0);
    const field = event.target as HTMLInputElement;
    const selector = field.id ? `#${field.id}` : undefined;
    const message = translateUi(field.id === "basics-name" ? "Please enter a tour name."
      : field.id === "basics-category" ? "Please select a tour category."
      : field.id === "basics-location" ? "Please enter a service location."
      : field.id === "basics-duration" ? (field.validity.valueMissing ? "Please enter the tour duration." : "Tour duration must be between 0.05 and 168 hours.")
      : field.id === "basics-cutoff" ? "Booking cutoff must be between 0 and 168 hours."
      : "Please check the highlighted field.");
    triggerValidationError(message, { section: 1, ...(selector ? { selector } : {}) });
  }

  async function handleSaveBasics(
    e?: FormEvent<HTMLFormElement> | HTMLFormElement,
    options?: {
      skipClearEdited?: boolean;
      suppressToast?: boolean;
      onValidationError?: (message: string, selector: string) => void;
    },
  ): Promise<boolean> {
    if (e && "preventDefault" in e) {
      e.preventDefault();
    }
    const form = (e && "currentTarget" in e ? e.currentTarget : (e as HTMLFormElement | undefined)) || basicsFormRef.current;
    if (!form) return false;
    setSavingBasics(true);
    setError(null);
    setCodeError(null);
    setCutoffError(null);

    const data = new FormData(form);
    const nameValue = String(data.get("name") ?? "").trim();
    const locationValue = String(data.get("serviceLocation") ?? "").trim();
    const cutoffValue = String(data.get("bookingCutoffHours") ?? "").trim();
    const durationValue = String(data.get("durationHours") ?? "").trim();
    const invalid: [string, string] | null = !nameValue ? ["Please enter a tour name.", "#basics-name"]
      : nameValue.length < 2 || nameValue.length > 200 ? ["Tour name must be between 2 and 200 characters.", "#basics-name"]
      : !String(data.get("categoryId") ?? "") ? ["Please select a tour category.", "#basics-category"]
      : !locationValue ? ["Please enter a service location.", "#basics-location"]
      : locationValue.length < 2 || locationValue.length > 160 ? ["Service location must be between 2 and 160 characters.", "#basics-location"]
      : !durationValue || !Number.isFinite(Number(durationValue)) || Number(durationValue) < 0.05 || Number(durationValue) > 168 ? ["Tour duration must be between 0.05 and 168 hours.", "#basics-duration"]
      : cutoffValue && (!Number.isFinite(Number(cutoffValue)) || Number(cutoffValue) < 0 || Number(cutoffValue) > 168) ? ["Booking cutoff must be between 0 and 168 hours.", "#basics-cutoff"] : null;
    if (invalid) {
      const [message, selector] = invalid;
      if (options?.onValidationError) options.onValidationError(message, selector);
      else triggerValidationError(message, { section: 1, selector });
      setSavingBasics(false);
      return false;
    }

    const rawCutoff = String(data.get("bookingCutoffHours") ?? "").trim();
    const rawDuration = String(data.get("durationHours") ?? "").trim();

    // CREATE MODE:
    if (!activeProductId) {
      const name = String(data.get("name") ?? "").trim();
      let code = String(data.get("code") ?? createCode ?? "").trim().toUpperCase();
      const categoryId = String(data.get("categoryId") ?? "");
      const serviceLocation = String(data.get("serviceLocation") ?? "").trim();
      const bookingUnit = selectedBookingUnit;

      if (!name) {
        triggerValidationError("Please enter a tour name.", { section: 1, selector: "#basics-name" });
        setSavingBasics(false);
        return false;
      }

      if (!code) {
        code = toCodeSlug(name) || (fallbackCodeRef.current ??= "TOUR_" + Array.from(crypto.getRandomValues(new Uint8Array(4)), (v) => v.toString(16).padStart(2, "0")).join("").toUpperCase());
        setCreateCode(code);
      }

      if (code.length < 2) {
        const errorMsg = translateUi("Tour code must be at least 2 characters.");
        setCodeError(errorMsg);
        triggerValidationError(errorMsg, { section: 1, selector: "#basics-code" });
        setSavingBasics(false);
        return false;
      }

      if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(code)) {
        const errorMsg = translateUi("Code must start with a letter and use only letters, numbers, underscore, or hyphen.");
        setCodeError(errorMsg);
        triggerValidationError(errorMsg, { section: 1, selector: "#basics-code" });
        setSavingBasics(false);
        return false;
      }

      if (!categoryId) {
        triggerValidationError("Please select a tour category.", { section: 1, selector: "#basics-category" });
        setSavingBasics(false);
        return false;
      }

      if (!serviceLocation) {
        triggerValidationError("Please enter a service location.", { section: 1, selector: "#basics-location" });
        setSavingBasics(false);
        return false;
      }

      const durationMinutes = rawDuration === "" ? null : hoursToMinutes(Number(rawDuration));
      if (durationMinutes !== null && durationMinutes < 1) {
        triggerValidationError("Tour duration must be at least 1 minute.", { section: 1, selector: "#basics-duration" });
        setSavingBasics(false);
        return false;
      }

      try {
        const res = await fetch("/api/platform/catalog/products", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code,
            name,
            categoryId,
            serviceLocation,
            bookingUnit: "PER_PERSON",
            bookingCutoffMinutes: rawCutoff === "" ? null : hoursToMinutes(Number(rawCutoff)),
            durationMinutes,
            hidePriceOnLanding,
          }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => null) as { error?: string; message?: string } | null;
          if (errData?.error === "CATALOG_CONFLICT") {
            const conflictMsg = translateUi("A tour with code '{code}' already exists. Please choose a different code.", { code });
            setCodeError(conflictMsg);
            throw new Error(conflictMsg);
          }
          throw new Error(errData?.message || errData?.error || translateUi("Unable to create tour."));
        }

        const payload = (await res.json()) as { data: Product };
        setProduct(payload.data);
        setBasicName(payload.data.name);
        setHidePriceOnLanding(Boolean(payload.data.hidePriceOnLanding));
        setActiveProductId(payload.data.id);
        toast.success(translateUi("Draft created successfully."));
        await completeSavedCallback(() => onProductUpdated?.());
        if (!options?.skipClearEdited) {
          setEdited(false);
        }
        setOpenDetailsSteps({ 1: false, 2: true, 3: false });
        openTab(0);
        return true;
      } catch (createErr) {
        const message = requestErrorMessage(createErr, translateUi("Unable to create tour"));
        triggerValidationError(message);
        return false;
      } finally {
        setSavingBasics(false);
      }
    }

    // EDIT MODE:
    const name = String(data.get("name") ?? "").trim();
    const categoryId = String(data.get("categoryId") ?? "");
    const serviceLocation = String(data.get("serviceLocation") ?? "").trim();

    if (!name) {
      navigateAfterBasicsSaveRef.current = null;
      triggerValidationError("Please enter a tour name.", { section: 1, selector: "#basics-name" });
      setSavingBasics(false);
      return false;
    }

    if (!categoryId) {
      navigateAfterBasicsSaveRef.current = null;
      triggerValidationError("Please select a tour category.", { section: 1, selector: "#basics-category" });
      setSavingBasics(false);
      return false;
    }

    if (!serviceLocation) {
      navigateAfterBasicsSaveRef.current = null;
      triggerValidationError("Please enter a service location.", { section: 1, selector: "#basics-location" });
      setSavingBasics(false);
      return false;
    }

    const durationMinutes = rawDuration === "" ? null : hoursToMinutes(Number(rawDuration));
    if (durationMinutes !== null && durationMinutes < 1) {
      navigateAfterBasicsSaveRef.current = null;
      triggerValidationError("Tour duration must be at least 1 minute.", { section: 1, selector: "#basics-duration" });
      setSavingBasics(false);
      return false;
    }

    const body: Record<string, unknown> = {
      name,
      categoryId,
      serviceLocation,
      expectedUpdatedAt: product?.updatedAt,
      bookingCutoffMinutes: rawCutoff === "" ? null : hoursToMinutes(Number(rawCutoff)),
      durationMinutes,
      hidePriceOnLanding,
    };

    if (product) {
      body["bookingUnit"] = "PER_PERSON";
    }

    try {
      const res = await fetch(
        `/api/platform/catalog/products/${encodeURIComponent(activeProductId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => null) as { error?: string; message?: string } | null;
        if (res.status === 409 && /changed|concurrent/i.test(errData?.message ?? errData?.error ?? "")) setBasicsConflict(true);
        throw new Error(errData?.message || translateUi("Unable to save tour details. Your changes are retained. Please try again."));
      }

      const updated = (await res.json()) as { data: Product };
      flushSync(() => {
        setProduct(updated.data);
        setBasicName(updated.data.name);
        setHidePriceOnLanding(Boolean(updated.data.hidePriceOnLanding));
      });
      setBasicsConflict(false);
      if (!options?.skipClearEdited) setSectionDirty("basics", false);
      if (!options?.suppressToast) toast.success(translateUi("Tour details saved."));
      await completeSavedCallback(() => onProductUpdated?.());
      if (!options?.skipClearEdited) await refreshEditorMetadata();
      if (navigateAfterBasicsSaveRef.current !== null) {
        const next = navigateAfterBasicsSaveRef.current;
        navigateAfterBasicsSaveRef.current = null;
        openTab(next);
      }
      return true;
    } catch (saveErr) {
      navigateAfterBasicsSaveRef.current = null;
      const message = requestErrorMessage(saveErr, translateUi("Unable to save tour"));
      triggerValidationError(message);
      return false;
    } finally {
      setSavingBasics(false);
    }
  }

  async function submitFormAsync(element: HTMLElement | null): Promise<boolean> {
    if (!element) {
      triggerValidationError("This section is still loading. Please wait and try saving again.");
      return false;
    }
    const save = (element as HTMLElement & { __submitAsync?: () => Promise<boolean> }).__submitAsync;
    if (element instanceof HTMLFormElement && !element.checkValidity()) {
      const field = [...element.elements].find(item => item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement || item instanceof HTMLSelectElement ? !item.validity.valid : false) as HTMLInputElement | undefined;
      if (field) {
        field.id ||= "tour-invalid-" + crypto.randomUUID();
        field.setAttribute("aria-invalid", "true");
        const label = field.labels?.[0]?.textContent?.replace(/\s+/g, " ").trim() ?? "This field";
        triggerValidationError(label + ": " + field.validationMessage, { selector: "#" + field.id });
      }
      return false;
    }
    if (save) return (await save()) !== false;
    triggerValidationError("Complete or cancel the open editor using its save button before continuing.");
    return false;
  }

  const SECTION_LABELS: Record<string, string> = {
    basics: "Basic Details",
    media: "Photos & Media",
    content: "Story & Descriptions",
    pricing: "Base & Partner Rates",
    options: "Tour Options & Choices",
    extras: "Extra Services (Add-ons)",
    availability: "Schedule & Capacity",
    ageRules: "Age Bands",
    exceptionRules: "Cancellation Policy",
    guides: "Guide Settings",
    access: "Partner Access",
    documents: "Document Requirements",
    tags: "Tags & Categories",
  };

  async function handleUnifiedSave(): Promise<boolean> {
    if (savingUnified) return false;
    setError(null);
    setCodeError(null);
    if (!activeProductId) return handleSaveBasics(basicsFormRef.current ?? undefined);

    const sections = activeTab === 0 ? ["basics", "media", "content"]
      : activeTab === 1 ? [activePricingSubTab === "rates" ? "pricing" : activePricingSubTab]
      : activeTab === 2 ? ["availability"]
      : activeTab === 3 ? activePolicySubTab === "ageRules" ? ["ageRules", "exceptionRules"] : [activePolicySubTab] : [];

    const targets: Record<string, string> = {
      media: "product-media-editor", content: "product-content-form", pricing: "product-pricing-form",
      options: "product-options-editor", extras: "product-extra-services-editor", availability: "product-availability-editor",
      ageRules: "product-age-bands-form", exceptionRules: "product-exception-rules-form", guides: "product-guide-settings-form",
      access: "product-partner-access-form", documents: "product-document-requirements-form", tags: "product-tags-editor",
    };

    const dirtyList = sections.filter((s) => dirtySections[s] || dirtySections["generic"]);
    if (dirtyList.length === 0) {
      return true;
    }

    setSavingUnified(true);
    const savedSections: string[] = [];
    const failedSections: { key: string; label: string; error?: string; field?: string }[] = [];

    try {
      for (const section of dirtyList) {
        const revision = sectionRevisions.current[section] ?? 0;
        const sectionLabel = translateUi(SECTION_LABELS[section] ?? section);
        const failure: (typeof failedSections)[number] = { key: section, label: sectionLabel };
        try {
          const ok = section === "basics"
            ? await handleSaveBasics(basicsFormRef.current ?? undefined, {
                skipClearEdited: true,
                suppressToast: dirtyList.length > 1,
                onValidationError: (message, selector) => {
                  failure.error = message;
                  failure.field = selector;
                },
              })
            : await submitFormAsync(document.getElementById(targets[section] ?? ""));

          if (ok) {
            savedSections.push(sectionLabel);
            if ((sectionRevisions.current[section] ?? 0) === revision) {
              setSectionDirty(section, false);
            }
          } else {
            failedSections.push(failure);
          }
        } catch (sectionErr) {
          const errorMsg = requestErrorMessage(sectionErr, translateUi("Failed to save changes."));
          failedSections.push({ key: section, label: sectionLabel, error: errorMsg });
        }
      }

      if (savedSections.length > 0) {
        await completeSavedCallback(() => onProductUpdated?.());
      }

      if (failedSections.length === 0) {
        if (savedSections.length > 1) {
          toast.success(
            translateUi("All changes saved successfully ({sections}).", {
              sections: savedSections.join(", "),
            }),
          );
        } else if (savedSections.length === 1 && dirtyList.length === 1 && dirtyList[0] !== "basics") {
          toast.success(
            translateUi("{section} saved successfully.", {
              section: savedSections[0] ?? "",
            }),
          );
        }
        return true;
      }

      const firstFailed = failedSections[0]!;
      const targetSelector = targets[firstFailed.key] ? `#${targets[firstFailed.key]}` : undefined;
      const targetOptions = targetSelector ? { selector: targetSelector } : undefined;

      if (savedSections.length > 0) {
        const detail = firstFailed.error ? `: ${translateUi(firstFailed.error)}` : "";
        const partialMessage = translateUi(
          "Partially saved: {saved} were saved, but {failed} failed to save{detail}. Unsaved edits in {failed} are retained.",
          {
            saved: savedSections.join(", "),
            failed: failedSections.map((f) => f.label).join(", "),
            detail,
          },
        );
        toast.warning(partialMessage, { duration: 9000 });
        if (!firstFailed.field) triggerValidationError(partialMessage, targetOptions);
      } else if (!firstFailed.field) {
        const detail = firstFailed.error ? `: ${firstFailed.error}` : "";
        const failMessage = translateUi(
          "Unable to save {failed}{detail}. Your edits are retained. Please try again.",
          {
            failed: failedSections.map((f) => f.label).join(", "),
            detail,
          },
        );
        triggerValidationError(failMessage, targetOptions);
      }
      if (firstFailed.field && firstFailed.error) {
        triggerValidationError(firstFailed.error, { section: 1, selector: firstFailed.field });
      }

      return false;
    } finally {
      await refreshEditorMetadata();
      setSavingUnified(false);
    }
  }

  async function refreshEditorMetadata() {
    if (!activeProductId || basicsDirty.current) return;
    try {
      const latest = await apiFetch<Product>(`/api/platform/catalog/products/${encodeURIComponent(activeProductId)}`);
      if (basicsDirty.current) return;
      setProduct(latest); setBasicName(latest.name); setHidePriceOnLanding(Boolean(latest.hidePriceOnLanding)); setBasicsReset(value => value + 1);
    } catch { /* The save result remains authoritative; publication checks have their own retry. */ }
  }

  async function reloadBasics() {
    if (!await confirm({ title: translateUi("Load latest tour basics?"), message: translateUi("This replaces your unsaved basic details with the latest saved values. Changes in other sections are retained."), confirmLabel: translateUi("Load latest tour basics") })) return;
    await loadProductData(true);
    setBasicsReset(value => value + 1);
    setSectionDirty("basics", false);
    setBasicsConflict(false);
  }

  const handleDiscardChanges = useCallback((onProceed?: () => void) => {
    setEdited(false);
    setDiscardCount((prev) => prev + 1);
    basicsFormRef.current?.reset();
    const pricingForm = document.getElementById("product-pricing-form") as HTMLFormElement | null;
    pricingForm?.reset();
    const ageForm = document.getElementById("product-age-bands-form") as HTMLFormElement | null;
    ageForm?.reset();
    const exceptionForm = document.getElementById("product-exception-rules-form") as HTMLFormElement | null;
    exceptionForm?.reset();
    const accessForm = document.getElementById("product-partner-access-form") as HTMLFormElement | null;
    accessForm?.reset();
    const guideForm = document.getElementById("product-guide-settings-form") as HTMLFormElement | null;
    guideForm?.reset();
    const docForm = document.getElementById("product-document-requirements-form") as HTMLFormElement | null;
    docForm?.reset();
    if (activeProductId) {
      void loadProductData(true);
    }
    toast.info(translateUi("Unsaved changes discarded."));
    if (onProceed) {
      onProceed();
    }
  }, [activeProductId, loadProductData, translateUi]);

  function warnUnsavedChanges(onProceed?: () => void) {
    toast.warning(
      translateUi("You have unsaved changes. Please save before switching to another tab or page."),
      {
        title: translateUi("Unsaved changes"),
        duration: 8000,
        secondaryAction: {
          label: translateUi("Discard changes"),
          variant: "ghost",
          onClick: () => {
            handleDiscardChanges(onProceed);
          },
        },
        action: {
          label: translateUi("Save changes"),
          onClick: () => {
            void handleUnifiedSave().then((success) => {
              if (success && onProceed) {
                onProceed();
              }
            });
          },
        },
      },
    );
  }

  async function handleOpenPreview() {
    if (!activeProductId) return;
    if (edited) {
      const willSave = await confirm({
        title: translateUi("Save changes before preview?"),
        message: translateUi(
          "Unsaved edits must be saved before previewing as a partner. Saving changes to a published tour updates its live configuration."
        ),
        confirmLabel: translateUi("Save & Preview"),
      });
      if (!willSave) return;
      const saveSuccess = await handleUnifiedSave();
      if (!saveSuccess) return;
    }
    setPreviewOpen(true);
  }

  // Publish directly after the server validates tour readiness.
  async function handleStatusTransition(targetStatus: ProductStatus) {
    if (!activeProductId) return;
    setPublishingBusy(true);
    setError(null);

    try {
      const changeStatus = async (status: ProductStatus) => {
        const res = await fetch(`/api/platform/catalog/products/${encodeURIComponent(activeProductId)}/status`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        });
        if (!res.ok) await readApiData(res);
        return (await res.json() as { data: Product }).data;
      };
      setProduct(await changeStatus(targetStatus));
      toast.success(
        translateUi(
          targetStatus === "PUBLISHED"
            ? "Tour published."
            : "Tour status updated.",
        ),
      );
      onProductUpdated?.();
      void loadProductData(true);
    } catch (statusErr) {
      reportFormError({
        error: statusErr,
        translate: translateUi,
        title: translateUi("Status update failed"),
      });
    } finally {
      setPublishingBusy(false);
    }
  }

  const tabs = [
    { id: "details", label: "Details & media", icon: Layers },
    { id: "pricing", label: "Pricing & add-ons", icon: CircleDollarSign },
    { id: "schedule", label: "Schedule & tour time slots", icon: Calendar },
    { id: "policies", label: "Policies & access", icon: ShieldCheck },
    { id: "publish", label: "Review & publish", icon: CheckCircle2 },
  ] as const;

  function handleSaveAndContinue() {
    if (activeTab < 4) {
      if (edited) {
        warnUnsavedChanges(() => openTab(activeTab + 1));
        return;
      }
      openTab(activeTab + 1);
    }
  }

  function handleTabClick(index: number) {
    if (index === activeTab) return;
    if (edited) {
      warnUnsavedChanges(() => openTab(index));
      return;
    }
    openTab(index);
  }

  return (
    <>
      <EditorDialog
      closeOnBackdrop
      contentClassName="fp-themed-dialog h-[min(90vh,calc(100dvh-2rem))]"
      wide={Boolean(activeProductId)}
      resetKey={`${activeTab}-${activeProductId ?? "new"}`}
      subNavigation={null}
      headerAction={
        activeProductId ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleOpenPreview}
            className="inline-flex size-8 items-center gap-1.5 rounded-lg border-border p-0 text-xs font-semibold text-foreground hover:bg-muted sm:w-auto sm:px-3"
            aria-label={translateUi("Preview as Partner")}
          >
            <Eye className="size-3.5 text-primary" />
            <span className="hidden sm:inline"><T source="Preview as Partner" /></span>
          </Button>
        ) : null
      }
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-words">
            {product?.localizedName ?? product?.name ?? translateUi("Create new tour")}
          </span>
          {product && statusBadge(product.status)}
        </span>
      }
      description={translateUi(
        activeProductId
          ? "Manage tour details, rates, tour time slot schedules, and review publish readiness."
          : "Enter the essential details. Content, photos, pricing, and tour time slot rules can be configured right after saving.",
      )}
      navigation={
        activeProductId ? (
          <div
            role="tablist"
            aria-label={translateUi("Tour configuration sections")}
            className="w-full overflow-x-auto no-scrollbar scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-full border border-border/80 bg-muted/40 p-1 shadow-2xs dark:border-white/10 dark:bg-white/5"
          >
            <AnimatedTabs
              activeId={activeTab}
              className="flex items-center gap-1 w-max min-w-max"
              gliderClassName="bg-[#0b1329]/10 ring-1 ring-[#0b1329]/15 text-[#0b1329] shadow-xs font-bold dark:bg-white/10 dark:text-white dark:ring-white/15"
            >
              {tabs.map((tabItem, index) => {
                const Icon = tabItem.icon;
                const isSelected = activeTab === index;
                return (
                  <button
                    key={tabItem.id}
                    role="tab"
                    data-tab-id={index}
                    id={"product-tab-" + index}
                    aria-controls={"product-panel-" + index}
                    tabIndex={isSelected ? 0 : -1}
                    onKeyDown={(event) => {
                      const rtl = event.currentTarget.closest("[dir=rtl]") || document.documentElement.dir === "rtl";
                      const direction = event.key === "ArrowRight" ? (rtl ? -1 : 1) : event.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
                      if (!direction && event.key !== "Home" && event.key !== "End") return;
                      event.preventDefault();
                      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + direction + tabs.length) % tabs.length;
                      handleTabClick(next);
                      document.getElementById("product-tab-" + next)?.focus();
                    }}
                    aria-selected={isSelected}
                    disabled={savingUnified || savingBasics || publishingBusy || savingGuides || savingOptions || savingMedia || savingExtras || index === 1 && !canPricing}
                    onClick={() => handleTabClick(index)}
                    className={cn(
                      "flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329]/20 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer",
                      isSelected
                        ? "text-[#0b1329] font-bold dark:text-white"
                        : "text-muted-foreground hover:bg-[#0b1329]/5 hover:text-[#0b1329] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0 transition-colors" aria-hidden="true" />
                    <span>{translateUi(tabItem.label)}</span>
                  </button>
                );
              })}
            </AnimatedTabs>
          </div>
        ) : null
      }
      onClose={onExit}
      dirty={edited}
      busy={savingBasics || publishingBusy || savingGuides || savingOptions || savingMedia || savingExtras || savingAvailability || savingUnified}
      footer={(requestClose) => {
        const isAnyBusy = savingBasics || publishingBusy || savingGuides || savingOptions || savingMedia || savingExtras || savingAvailability || savingUnified;

        if (!activeProductId) {
          return (
            <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs text-muted-foreground">
                <T source="Required fields are marked with *." />
              </span>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={requestClose}
                  disabled={isAnyBusy}
                  className="flex-1 sm:flex-initial"
                >
                  {translateUi("Cancel")}
                </Button>
                <Button permission={isInitialNew ? "tours.create" : "tours.edit"}
                  type="submit"
                  form="product-basics-form"
                  disabled={loading || isAnyBusy || categories.length === 0}
                  className="flex-1 sm:flex-initial rounded-full px-5 shadow-sm bg-[#d4af37] font-bold text-[#0b1329] hover:bg-[#e6c55a] border-0"
                >
                  {savingBasics ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  {translateUi(savingBasics ? "Creating draft…" : "Create draft & continue")}
                </Button>
              </div>
            </div>
          );
        }

        const stepLabels = [
          "Details & media",
          "Pricing & add-ons",
          "Schedule & tour time slots",
          "Policies & access",
          "Review & publish",
        ];

        return (
          <div className="flex w-full items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              {activeTab > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isAnyBusy}
                  onClick={() => {
                    if (edited) {
                      warnUnsavedChanges(() => openTab(activeTab - 1));
                      return;
                    }
                    openTab(activeTab - 1);
                  }}
                  className="shrink-0 gap-1 rounded-full border-[#e5e0d2] px-3.5 sm:px-4 text-xs sm:text-sm font-semibold text-[#0b1329] hover:border-[#d4af37] hover:bg-[#f8f6f0] dark:border-white/15 dark:text-white"
                >
                  <ChevronLeft className="size-3.5 sm:size-4 rtl:rotate-180" aria-hidden="true" />
                  <T source="Back" />
                </Button>
              )}
              <div className="hidden sm:block min-w-0 text-xs text-muted-foreground text-start">
                <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#674d0d] dark:text-[#d4af37]">
                  {translateUi("Step {current} of 5: {label}", {
                    current: activeTab + 1,
                    label: translateUi(stepLabels[activeTab] ?? ""),
                  })}
                </span>
                <span>
                  {edited
                    ? translateUi("You have unsaved changes in this section. Save before continuing.")
                    : translateUi("All changes are up to date.")}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 ms-auto shrink-0">
              {/* UNIFIED SAVE BUTTON: appears next to Continue button whenever edited is true and not on publish review tab */}
              {edited && activeProductId && activeTab < 4 && (
                <Button
                  permission="tours.edit"
                  type="button"
                  disabled={loading || isAnyBusy}
                  onClick={() => void handleUnifiedSave()}
                  className="gap-1.5 sm:gap-2 rounded-full px-3.5 sm:px-5 text-xs sm:text-sm font-bold shadow-xs bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] border-0 shrink-0"
                >
                  {isAnyBusy ? (
                    <LoaderCircle className="size-3.5 sm:size-4 animate-spin" />
                  ) : (
                    <Save className="size-3.5 sm:size-4" />
                  )}
                  <span>{translateUi(isAnyBusy ? "Saving…" : "Save")}</span>
                </Button>
              )}

              {activeTab < 4 ? (
                <Button
                  permission="tours.edit"
                  type="button"
                  disabled={isAnyBusy}
                  onClick={handleSaveAndContinue}
                  className="gap-1 rounded-full bg-[#d4af37] px-4 sm:px-5 text-xs sm:text-sm font-bold text-[#0b1329] hover:bg-[#e6c55a] shrink-0"
                >
                  <span>
                    {translateUi(
                      activeTab === 0
                        ? "Continue to Pricing"
                        : activeTab === 1
                          ? "Continue to Schedule"
                          : activeTab === 2
                            ? "Continue to Policies"
                            : "Continue to Publish",
                    )}
                  </span>
                  <ChevronRight className="size-3.5 sm:size-4 rtl:rotate-180" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  variant="default"
                  onClick={requestClose}
                  disabled={isAnyBusy}
                  className="font-medium rounded-full px-5 sm:px-6 text-xs sm:text-sm shrink-0"
                >
                  {translateUi("Done")}
                </Button>
              )}
            </div>
          </div>
        );
      }}
    >
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive shadow-xs animate-in fade-in duration-200"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <AlertCircle className="size-4 shrink-0 text-destructive" />
            <span className="break-words font-medium">{translateUi(error)}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!categories.length && (
              <Button size="sm" variant="outline" onClick={() => void loadProductData()}>
                <T source="Retry" />
              </Button>
            )}
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label={translateUi("Dismiss error")}
              className="rounded-lg p-1 text-destructive/70 hover:bg-destructive/15 hover:text-destructive"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {basicsConflict && <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><p><T source="Another Admin changed this tour. Your edits are retained. Review the latest tour basics before saving again." /></p><Button type="button" variant="outline" disabled={savingUnified || savingBasics} onClick={() => void reloadBasics()}><T source="Load latest tour basics" /></Button></div>}
      <div onChange={(e) => {
        if (e.target instanceof HTMLElement) {
          // Radix can synchronize its hidden select when options arrive. Form edits use our separate native bridge.
          if (e.target.matches('select[aria-hidden="true"]:not([data-slot="select-native"])')) return;
          e.target.removeAttribute("aria-invalid");
          if (e.target.closest("[data-editor-independent]")) return;
        }
        setSectionDirty(resolveSectionFromEvent(e.target), true);
      }} className="[&_h2]:text-base [&_h3]:text-sm [&_[data-slot=card-title]]:text-sm [&_[data-slot=card]]:shadow-none">
        {/* =============================================================== */}
        {/* TAB 0: DETAILS & MEDIA                                          */}
        {/* =============================================================== */}
        <div role="tabpanel" id="product-panel-0" aria-labelledby="product-tab-0" hidden={activeTab !== 0} className="space-y-4">
          {activeProductId && loading && !product ? (
            <TabLoadingSkeleton
              type="general"
              title={translateUi("Tour basics & details")}
              description={translateUi("Loading essential tour details, media, and multilingual descriptions…")}
            />
          ) : !activeProductId ? (
            /* =========================================================== */
            /* FOCUSED CREATE NEW TOUR VIEW (NO TABS-IN-TABS NOISE)       */
            /* =========================================================== */
            <div className="max-w-2xl mx-auto py-2 space-y-4">
              {/* Visual Creation Roadmap Indicator */}
              <div className="flex items-center justify-between gap-1 p-1 rounded-xl bg-muted/40 border border-border/60 text-[10px] sm:text-xs font-semibold text-muted-foreground overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background text-primary font-bold shadow-2xs border border-primary/25 shrink-0">
                  <span className="grid size-4 place-items-center rounded-full bg-primary text-primary-foreground text-[10px] font-black">1</span>
                  <span><T source="Essentials" /></span>
                </div>
                <ChevronRight className="size-3 text-muted-foreground/40 shrink-0 rtl:rotate-180" />
                <div className="flex items-center gap-1 px-2 py-1 opacity-60 shrink-0">
                  <span>2. <T source="Media" /></span>
                </div>
                <ChevronRight className="size-3 text-muted-foreground/40 shrink-0 rtl:rotate-180" />
                <div className="flex items-center gap-1 px-2 py-1 opacity-60 shrink-0">
                  <span>3. <T source="Pricing" /></span>
                </div>
                <ChevronRight className="size-3 text-muted-foreground/40 shrink-0 rtl:rotate-180" />
                <div className="flex items-center gap-1 px-2 py-1 opacity-60 shrink-0">
                  <span>4. <T source="Schedule" /></span>
                </div>
                <ChevronRight className="size-3 text-muted-foreground/40 shrink-0 rtl:rotate-180" />
                <div className="flex items-center gap-1 px-2 py-1 opacity-60 shrink-0">
                  <span>5. <T source="Publish" /></span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#e5e0d2] bg-white p-5 sm:p-7 shadow-xs space-y-5 dark:border-white/10 dark:bg-white/5">
                <div className="flex items-center gap-3 border-b border-[#e5e0d2] pb-4 dark:border-white/10">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#674d0d] dark:text-[#d4af37]">
                    <Sparkles className="size-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#0b1329] dark:text-white">
                      <T source="Create New Tour" />
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      <T source="Enter the tour essentials. Photos, pricing, and schedules can be set right after creation." />
                    </p>
                  </div>
                </div>

                <form ref={basicsFormRef} id="product-basics-form" onSubmit={handleSaveBasics} onInvalidCapture={handleBasicsInvalid} className="space-y-4">
                  {/* Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white" htmlFor="basics-name">
                      <T source="Tour name *" />
                    </label>
                    <Input
                      id="basics-name"
                      name="name"
                      placeholder={translateUi("e.g. Nile Dinner Cruise with Live Show")}
                      required
                      minLength={2}
                      maxLength={160}
                      className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                      onChange={(e) => {
                        if (!codeTouched) {
                          const slug = toCodeSlug(e.target.value);
                          setCreateCode(slug);
                          setCodeError(null);
                        }
                      }}
                    />
                    {createCode && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Tag className="size-3 text-[#d4af37]" />
                          <span><T source="Generated tour code:" /></span>
                          <code className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-muted text-foreground border border-border/60">
                            {createCode}
                          </code>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground border border-border/40">
                          <User className="size-2.5 text-primary" />
                          <T source="Per person pricing" />
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Category & Location Grid */}
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white" htmlFor="basics-category">
                          <T source="Category *" />
                        </label>
                        <Can permission="tours.edit"><button
                          type="button"
                          onClick={() => {
                            setCategoryError(null);
                            setNewCategoryName("");
                            setNewCategoryCode("");
                            setNewCategoryCodeTouched(false);
                            setCreateCategoryOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#674d0d] hover:text-[#0b1329] dark:text-[#d4af37] dark:hover:text-white transition-colors cursor-pointer"
                        >
                          <Plus className="size-3" />
                          <T source="New category" />
                        </button></Can>
                      </div>
                      <Select
                        id="basics-category"
                        name="categoryId"
                        value={selectedCategoryId ?? categories[0]?.id ?? ""}
                        onChange={(e) => setSelectedCategoryId(e.target.value)}
                        required
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs sm:text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/30"
                      >
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {<T source={cat.name} />}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white">
                        <MapPin className="size-3.5 text-muted-foreground" />
                        <label htmlFor="basics-location">
                          <T source="Location *" />
                        </label>
                      </div>
                      <Input
                        id="basics-location"
                        name="serviceLocation"
                        defaultValue="Cairo, Egypt"
                        placeholder={translateUi("e.g. Cairo, Egypt")}
                        required
                        maxLength={160}
                        className="rounded-xl h-10 text-xs sm:text-sm"
                      />
                    </div>
                  </div>

                  {/* Duration & Cutoff Grid */}
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white">
                        <Clock className="size-3.5 text-muted-foreground" />
                        <label htmlFor="basics-duration">
                          <T source="Duration (hours) *" />
                        </label>
                      </div>
                      <Input
                        id="basics-duration"
                        name="durationHours"
                        type="number"
                        min={0.05}
                        max={168}
                        step="any"
                        defaultValue="3"
                        required
                        placeholder={translateUi("e.g. 3")}
                        className="rounded-xl h-10 text-xs sm:text-sm font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white">
                        <Timer className="size-3.5 text-muted-foreground" />
                        <label htmlFor="basics-cutoff">
                          <T source="Booking cutoff (hours before the tour time slot)" />
                        </label>
                      </div>
                      <Input
                        id="basics-cutoff"
                        name="bookingCutoffHours"
                        aria-invalid={cutoffError ? true : undefined}
                        aria-describedby={cutoffError ? "basics-cutoff-error" : undefined}
                        onChange={() => setCutoffError(null)}
                        type="number"
                        min={0}
                        max={168}
                        step="any"
                        defaultValue="2"
                        placeholder={translateUi("e.g. 2")}
                        className="rounded-xl h-10 text-xs sm:text-sm font-mono"
                      />
                      {cutoffError && <p id="basics-cutoff-error" className="text-xs text-destructive">{translateUi(cutoffError)}</p>}
                    </div>
                  </div>

                  {/* Tour Price Visibility on Landing Page Toggle */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/80 bg-background/60 shadow-2xs">
                    <div className="space-y-0.5 pe-3">
                      <label htmlFor="basics-hide-price-create" className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white flex items-center gap-1.5 cursor-pointer">
                        {hidePriceOnLanding ? (
                          <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <Eye className="size-4 text-[#d4af37]" />
                        )}
                        <T source="Tour price on landing page" />
                      </label>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <T source="Choose whether the tour starting price appears or disappears on the public landing page." />
                      </p>
                    </div>
                    <button
                      type="button"
                      id="basics-hide-price-create"
                      role="switch"
                      aria-checked={!hidePriceOnLanding}
                      onClick={() => setHidePriceOnLanding((prev) => !prev)}
                      className={cn(
                        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2",
                        !hidePriceOnLanding ? "bg-[#d4af37]" : "bg-muted"
                      )}
                    >
                      <span
                        className={cn(
                          "pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out",
                          !hidePriceOnLanding ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0"
                        )}
                      />
                    </button>
                  </div>

                  {/* Optional Code Customization Collapsible */}
                  <details className="rounded-2xl border border-[#e5e0d2] bg-[#faf9f5]/50 overflow-hidden dark:border-white/10 dark:bg-white/[0.02]">
                    <summary className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-xs font-semibold select-none hover:bg-muted/40 transition-colors">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <Tag className="size-3.5 text-[#d4af37]" />
                        <T source="Advanced: Custom tour code" />
                      </span>
                      <span className="font-mono text-[10px] uppercase text-muted-foreground">{createCode || translateUi("auto")}</span>
                    </summary>
                    <div className="p-4 border-t border-[#e5e0d2] bg-white space-y-2 dark:border-white/10 dark:bg-transparent">
                      <Input
                        id="basics-code"
                        name="code"
                        value={createCode}
                        placeholder={translateUi("e.g. NILE_CRUISE_01")}
                        maxLength={50}
                        className="font-mono text-xs uppercase rounded-xl h-10"
                        onChange={(e) => {
                          setCodeTouched(true);
                          setCodeError(null);
                          setCreateCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "_"));
                        }}
                      />
                      {codeError ? (
                        <p className="text-xs text-destructive font-medium">{translateUi(codeError)}</p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          <T source="Unique system code. Automatically generated from tour name if left blank." />
                        </p>
                      )}
                    </div>
                  </details>
                </form>
              </div>
            </div>
          ) : (
            /* =========================================================== */
            /* CONFIGURE DETAILS & MEDIA (3 COLLAPSIBLE NUMBERED STEPS)   */
            /* =========================================================== */
            <div className="space-y-4">
              {/* Step 1: Tour basics */}
              <EditorSection
                number={1}
                title={translateUi("Tour basics")}
                summary={
                  product ? (
                    <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{product.localizedName ?? product.name}</span>
                      <span>·</span>
                      <span>{product.category?.name ? <T source={product.category.name} /> : ""}</span>
                      <span>·</span>
                      <span><T source={product.serviceLocation} /></span>
                      <span>·</span>
                      <span>{minutesToHours(product.durationMinutes ?? 180)} <T source="hours" /></span>
                    </span>
                  ) : (
                    translateUi("Core product naming, location, category, and duration.")
                  )
                }
                open={Boolean(openDetailsSteps[1])}
                onOpenChange={(isOpen) => toggleDetailsStep(1, isOpen)}
              >
                <div id="details-basics" className="space-y-4">
                  <form key={basicsReset} ref={basicsFormRef} id="product-basics-form" onSubmit={handleSaveBasics} onInvalidCapture={handleBasicsInvalid} className="space-y-4">
                    {edited && (
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 font-medium">
                        <span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                        <T source="You have unsaved changes. Click 'Save changes' in the bottom bar to save." />
                      </div>
                    )}

                    {/* Sub-card 1: Identity & Classification */}
                    <div className="rounded-2xl border border-[#e5e0d2] bg-[#faf9f5]/50 p-4 sm:p-5 space-y-4 dark:border-white/10 dark:bg-white/[0.02]">
                      <div className="flex items-center gap-2 border-b border-[#e5e0d2] pb-2.5 dark:border-white/10">
                        <Tag className="size-3.5 text-[#d4af37]" />
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          <T source="Tour Identity & Classification" />
                        </h4>
                      </div>

                      <div className="grid gap-3.5 sm:grid-cols-2">
                        {/* Name */}
                        <div className="space-y-1.5 sm:col-span-2">
                          <label className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white" htmlFor="basics-name">
                            <T source="Tour name *" />
                          </label>
                          <Input
                            id="basics-name"
                            name="name"
                            defaultValue={product?.name ?? ""}
                        onChange={(event) => setBasicName(event.target.value)}
                            placeholder={translateUi("e.g. Nile Dinner Cruise with Live Show")}
                            required
                            minLength={2}
                            maxLength={160}
                            className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                          />
                        </div>

                        {/* Code (Read-only) */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white" htmlFor="basics-code">
                              <T source="Tour code" />
                            </label>
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground font-mono">
                              <Lock className="size-3" />
                              <T source="Permanent identifier" />
                            </span>
                          </div>
                          <Input
                            id="basics-code"
                            value={product?.code ?? ""}
                            disabled
                            className="bg-muted/70 font-mono text-xs cursor-not-allowed rounded-xl h-10"
                          />
                        </div>

                        {/* Category */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white" htmlFor="basics-category">
                              <T source="Category *" />
                            </label>
                            <Can permission="tours.edit"><button
                              type="button"
                              onClick={() => {
                                setCategoryError(null);
                                setNewCategoryName("");
                                setNewCategoryCode("");
                                setNewCategoryCodeTouched(false);
                                setCreateCategoryOpen(true);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#674d0d] hover:text-[#0b1329] dark:text-[#d4af37] dark:hover:text-white transition-colors cursor-pointer"
                            >
                              <Plus className="size-3" />
                              <T source="New category" />
                            </button></Can>
                          </div>
                          <Select
                            id="basics-category"
                            name="categoryId"
                            value={selectedCategoryId ?? product?.categoryId ?? categories[0]?.id ?? ""}
                            onChange={(e) => {
                              setSelectedCategoryId(e.target.value);
                              setEdited(true);
                            }}
                            required
                            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs sm:text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/30"
                          >
                            {categories.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {<T source={cat.name} />}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>
                    </div>

                    {/* Sub-card 2: Logistics & Operating Parameters */}
                    <div className="rounded-2xl border border-[#e5e0d2] bg-[#faf9f5]/50 p-4 sm:p-5 space-y-4 dark:border-white/10 dark:bg-white/[0.02]">
                      <div className="flex items-center gap-2 border-b border-[#e5e0d2] pb-2.5 dark:border-white/10">
                        <MapPin className="size-3.5 text-[#d4af37]" />
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          <T source="Logistics & Operating Parameters" />
                        </h4>
                      </div>

                      <div className="grid gap-3.5 sm:grid-cols-3">
                        {/* Location */}
                        <div className="space-y-1.5 sm:col-span-1">
                          <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white">
                            <MapPin className="size-3.5 text-muted-foreground" />
                            <label htmlFor="basics-location">
                              <T source="Location *" />
                            </label>
                          </div>
                          <Input
                            id="basics-location"
                            name="serviceLocation"
                            defaultValue={product?.serviceLocation ?? "Cairo, Egypt"}
                            placeholder={translateUi("e.g. Cairo, Egypt")}
                            required
                            maxLength={160}
                            className="rounded-xl h-10 text-xs sm:text-sm"
                          />
                        </div>

                        {/* Duration */}
                        <div className="space-y-1.5 sm:col-span-1">
                          <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white">
                            <Clock className="size-3.5 text-muted-foreground" />
                            <label htmlFor="basics-duration">
                              <T source="Duration (hours) *" />
                            </label>
                          </div>
                          <Input
                            id="basics-duration"
                            name="durationHours"
                            type="number"
                            min={0.05}
                            max={168}
                            step="any"
                            defaultValue={minutesToHours(product?.durationMinutes ?? 180)}
                            required
                            placeholder={translateUi("e.g. 2.5")}
                            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
                          />
                        </div>

                        {/* Cutoff */}
                        <div className="space-y-1.5 sm:col-span-1">
                          <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white">
                            <Timer className="size-3.5 text-muted-foreground" />
                            <label htmlFor="basics-cutoff">
                              <T source="Booking cutoff (hours)" />
                            </label>
                          </div>
                          <Input
                            id="basics-cutoff"
                            name="bookingCutoffHours"
                            aria-invalid={cutoffError ? true : undefined}
                            aria-describedby={cutoffError ? "basics-cutoff-error" : undefined}
                            onChange={() => setCutoffError(null)}
                            type="number"
                            min={0}
                            max={168}
                            step="any"
                            defaultValue={product?.bookingCutoffMinutes == null ? "" : minutesToHours(product.bookingCutoffMinutes)}
                            placeholder={translateUi("e.g. 2")}
                            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
                          />
                          {cutoffError && <p id="basics-cutoff-error" className="text-xs text-destructive">{translateUi(cutoffError)}</p>}
                        </div>

                        {/* Tour Price Visibility on Landing Page Toggle */}
                        <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/80 bg-background/60 shadow-2xs sm:col-span-3">
                          <div className="space-y-0.5 pe-3">
                            <label htmlFor="basics-hide-price-edit" className="text-xs sm:text-sm font-semibold text-[#0b1329] dark:text-white flex items-center gap-1.5 cursor-pointer">
                              {hidePriceOnLanding ? (
                                <EyeOff className="size-4 text-amber-600 dark:text-amber-400" />
                              ) : (
                                <Eye className="size-4 text-[#d4af37]" />
                              )}
                              <T source="Tour price on landing page" />
                            </label>
                            <p className="text-[11px] text-muted-foreground leading-relaxed">
                              <T source="Choose whether the tour starting price appears or disappears on the public landing page." />
                            </p>
                          </div>
                          <button
                            type="button"
                            id="basics-hide-price-edit"
                            role="switch"
                            aria-checked={!hidePriceOnLanding}
                            onClick={() => {
                              setHidePriceOnLanding((prev) => !prev);
                              setSectionDirty("basics", true);
                            }}
                            className={cn(
                              "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2",
                              !hidePriceOnLanding ? "bg-[#d4af37]" : "bg-muted"
                            )}
                          >
                            <span
                              className={cn(
                                "pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out",
                                !hidePriceOnLanding ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0"
                              )}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  </form>
                </div>
              </EditorSection>

              {/* Step 2: Photos & gallery */}
              <EditorSection
                number={2}
                title={translateUi("Photos & gallery")}
                summary={translateUi("Cover photo and gallery images displayed to travelers and partners.")}
                open={Boolean(openDetailsSteps[2])}
                onOpenChange={(isOpen) => toggleDetailsStep(2, isOpen)}
              >
                <div id="details-media">
                  <ProductMediaManagement initialProductId={activeProductId} hideProductSelect onBusyChange={setSavingMedia} onDirtyChange={dirty => setSectionDirty("media", dirty)} onSaved={() => { if (!savingUnified) void refreshEditorMetadata(); }} />
                </div>
              </EditorSection>

              {/* Step 3: Story & descriptions */}
              <EditorSection
                number={3}
                title={translateUi("Story & descriptions")}
                summary={translateUi("Tour descriptions, inclusions, highlights, and multilingual copy.")}
                open={Boolean(openDetailsSteps[3])}
                onOpenChange={(isOpen) => toggleDetailsStep(3, isOpen)}
              >
                <div id="details-content">
                  <ProductContentManagement initialProductId={activeProductId} canonicalName={basicName} expectedProductUpdatedAt={product?.updatedAt} onReload={() => void refreshEditorMetadata()} hideProductSelect />
                </div>
              </EditorSection>
            </div>
          )}
        </div>

        {/* =============================================================== */}
        {/* TAB 1: PRICING & ADD-ONS                                        */}
        {/* =============================================================== */}
        {activeProductId && visitedTabs.includes(1) && (
          <div role="tabpanel" id="product-panel-1" aria-labelledby="product-tab-1" hidden={activeTab !== 1} className="space-y-4">
            {/* Pricing Sub-Tabs Bar (Sticky pinned on scroll) */}
            <div
              className="sticky -top-4 sm:-top-5 z-20 -mx-5 sm:-mx-6 px-5 sm:px-6 py-2 bg-background/95 backdrop-blur-sm border-b border-border/80 flex items-center overflow-x-auto no-scrollbar shadow-2xs mb-1"
            >
              <div
                role="tablist"
                aria-label={translateUi("Pricing configuration sub-sections")}
                className="inline-flex items-center gap-1 p-1 bg-muted/40 rounded-full border border-border/70 dark:bg-white/5 dark:border-white/10"
              >
                {[
                  { id: "rates", label: "Base & partner rates", icon: CircleDollarSign },
                  { id: "extras", label: "Extra services (Add-ons)", icon: Sparkles },
                  { id: "options", label: "Custom options & choices", icon: Layers },
                ].map((subTab) => {
                  const Icon = subTab.icon;
                  const isSelected = activePricingSubTab === subTab.id;
                  return (
                    <Can key={subTab.id} permission="tours.edit">
                      <button
                        type="button"
                        role="tab"
                        id={`pricing-subtab-${subTab.id}`}
                        aria-controls={`pricing-subpanel-${subTab.id}`}
                        aria-selected={isSelected}
                        onClick={() => {
                          if (subTab.id === activePricingSubTab) return;
                          if (edited) {
                            warnUnsavedChanges(() => {
                              setActivePricingSubTab(subTab.id as typeof activePricingSubTab);
                              setVisitedPricingSubTabs((prev) =>
                                prev.includes(subTab.id) ? prev : [...prev, subTab.id],
                              );
                            });
                            return;
                          }
                          setActivePricingSubTab(subTab.id as typeof activePricingSubTab);
                          setVisitedPricingSubTabs((prev) =>
                            prev.includes(subTab.id) ? prev : [...prev, subTab.id],
                          );
                        }}
                        className={cn(
                          "fp-subtab-pill group inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329]/20 cursor-pointer border",
                          isSelected
                            ? "bg-[#0b1329]/10 text-[#0b1329] shadow-xs font-bold border-[#0b1329]/15 ring-1 ring-[#0b1329]/15 dark:bg-white/15 dark:text-white dark:border-white/15 dark:ring-white/15"
                            : "bg-transparent text-muted-foreground border-transparent hover:bg-[#0b1329]/5 hover:text-[#0b1329] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
                        )}
                      >
                        <Icon
                          className={cn(
                            "size-3.5 shrink-0 transition-colors",
                            isSelected
                              ? "text-[#0b1329] dark:text-white"
                              : "text-muted-foreground group-hover:text-[#0b1329] dark:text-white/60 dark:group-hover:text-white",
                          )}
                        />
                        <span>{translateUi(subTab.label)}</span>
                      </button>
                    </Can>
                  );
                })}
              </div>
            </div>

            {/* 1. Base & partner rates */}
            {visitedPricingSubTabs.includes("rates") && (
              <div
                role="tabpanel"
                id="pricing-subpanel-rates"
                aria-labelledby="pricing-subtab-rates"
                hidden={activePricingSubTab !== "rates"}
                className="space-y-4"
              >
                <div id="pricing-rates">
                  <ProductPricingManagement
                    key={`pricing-${activeProductId}-${discardCount}`}
                    initialProductId={activeProductId}
                    hideProductSelect
                    onSaved={() => setSectionDirty("pricing", false)}
                  />
                </div>
              </div>
            )}

            {/* 2. Extra services (Add-ons) */}
            {visitedPricingSubTabs.includes("extras") && (
              <div
                role="tabpanel"
                id="pricing-subpanel-extras"
                aria-labelledby="pricing-subtab-extras"
                hidden={activePricingSubTab !== "extras"}
                className="space-y-4"
              >
                <div id="pricing-extras">
                  <ProductExtraServicesManagement
                    key={`extras-${activeProductId}-${discardCount}`}
                    productId={activeProductId}
                    disabled={false}
                    onDirtyChange={dirty => setSectionDirty("extras", dirty)}
                    onBusyChange={setSavingExtras}
                    onSaved={() => { if (!savingUnified) void refreshEditorMetadata(); }}
                  />
                </div>
              </div>
            )}

            {/* 3. Custom options & choices */}
            {visitedPricingSubTabs.includes("options") && (
              <div
                role="tabpanel"
                id="pricing-subpanel-options"
                aria-labelledby="pricing-subtab-options"
                hidden={activePricingSubTab !== "options"}
                className="space-y-4"
              >
                <div id="pricing-options">
                  <ProductOptionsManagement
                    key={`options-${activeProductId}-${discardCount}`}
                    initialProductId={activeProductId}
                    hideProductSelect
                    onDirtyChange={(dirty) => { setSectionDirty("options", dirty); }}
                    onBusyChange={setSavingOptions}
                    onSaved={() => { if (!savingUnified) void refreshEditorMetadata(); }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 2: SCHEDULE & DEPARTURES                                    */}
        {/* =============================================================== */}
        {activeProductId && visitedTabs.includes(2) && (
          <div role="tabpanel" id="product-panel-2" aria-labelledby="product-tab-2" hidden={activeTab !== 2} className="space-y-4">
            <ProductAvailabilityManagement
              key={`availability-${activeProductId}-${discardCount}`}
              initialProductId={activeProductId}
              hideProductSelect
              onBusyChange={setSavingAvailability}
              onDirtyChange={(d) => setSectionDirty("availability", d)}
              onSaved={() => setSectionDirty("availability", false)}
            />
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 3: POLICIES & ACCESS                                        */}
        {/* =============================================================== */}
        {activeProductId && visitedTabs.includes(3) && (
          <div role="tabpanel" id="product-panel-3" aria-labelledby="product-tab-3" hidden={activeTab !== 3} className="space-y-4">
            {/* Policies Sub-Tabs Bar (Sticky pinned on scroll) */}
            <div
              className="sticky -top-4 sm:-top-5 z-20 -mx-5 sm:-mx-6 px-5 sm:px-6 py-2 bg-background/95 backdrop-blur-sm border-b border-border/80 flex items-center overflow-x-auto no-scrollbar shadow-2xs mb-1"
            >
              <div
                role="tablist"
                aria-label={translateUi("Policy configuration sub-sections")}
                className="inline-flex items-center gap-1 p-1 bg-muted/40 rounded-full border border-border/70 dark:bg-white/5 dark:border-white/10"
              >
                {[
                  { id: "ageRules", label: "Age & cancellation", icon: ShieldCheck },
                  { id: "guides", label: "Guides & languages", icon: Languages },
                  { id: "access", label: "Partner access", icon: Building2 },
                  { id: "documents", label: "Document requirements", icon: FileCheck },
                  { id: "tags", label: "Booking tags", icon: Tag },
                ].map((subTab) => {
                  const Icon = subTab.icon;
                  const isSelected = activePolicySubTab === subTab.id;
                  return (
                    <Can key={subTab.id} permission="tours.edit">
                      <button
                        type="button"
                        role="tab"
                        id={`policy-subtab-${subTab.id}`}
                        aria-controls={`policy-subpanel-${subTab.id}`}
                        aria-selected={isSelected}
                        onClick={() => {
                          if (subTab.id === activePolicySubTab) return;
                          if (edited) {
                            warnUnsavedChanges(() => {
                              setActivePolicySubTab(subTab.id as typeof activePolicySubTab);
                              setVisitedPolicySubTabs((prev) =>
                                prev.includes(subTab.id) ? prev : [...prev, subTab.id],
                              );
                            });
                            return;
                          }
                          setActivePolicySubTab(subTab.id as typeof activePolicySubTab);
                          setVisitedPolicySubTabs((prev) =>
                            prev.includes(subTab.id) ? prev : [...prev, subTab.id],
                          );
                        }}
                        className={cn(
                          "fp-subtab-pill group inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329]/20 cursor-pointer border",
                          isSelected
                            ? "bg-[#0b1329]/10 text-[#0b1329] shadow-xs font-bold border-[#0b1329]/15 ring-1 ring-[#0b1329]/15 dark:bg-white/15 dark:text-white dark:border-white/15 dark:ring-white/15"
                            : "bg-transparent text-muted-foreground border-transparent hover:bg-[#0b1329]/5 hover:text-[#0b1329] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
                        )}
                      >
                        <Icon
                          className={cn(
                            "size-3.5 shrink-0 transition-colors",
                            isSelected
                              ? "text-[#0b1329] dark:text-white"
                              : "text-muted-foreground group-hover:text-[#0b1329] dark:text-white/60 dark:group-hover:text-white",
                          )}
                        />
                        <span>{translateUi(subTab.label)}</span>
                      </button>
                    </Can>
                  );
                })}
              </div>
            </div>

            {/* 1. Age & Cancellation */}
            {visitedPolicySubTabs.includes("ageRules") && (
              <div
                role="tabpanel"
                id="policy-subpanel-ageRules"
                aria-labelledby="policy-subtab-ageRules"
                hidden={activePolicySubTab !== "ageRules"}
                className="space-y-4"
              >
                <div id="policies-age-rules" className="space-y-5">
                  <ProductAgeBandManagement
                    key={`age-${activeProductId}-${discardCount}`}
                    initialProductId={activeProductId}
                    hideProductSelect
                    embedded
                    onDirtyChange={(d) => setSectionDirty("ageRules", d)}
                    onSaved={() => setSectionDirty("ageRules", false)}
                  />
                  <ProductExceptionRuleManagement
                    key={`exception-${activeProductId}-${discardCount}`}
                    initialProductId={activeProductId}
                    hideProductSelect
                    embedded
                    onDirtyChange={(d) => setSectionDirty("exceptionRules", d)}
                    onSaved={() => setSectionDirty("exceptionRules", false)}
                  />
                </div>
              </div>
            )}

            {/* 2. Guide Languages */}
            {visitedPolicySubTabs.includes("guides") && (
              <div
                role="tabpanel"
                id="policy-subpanel-guides"
                aria-labelledby="policy-subtab-guides"
                hidden={activePolicySubTab !== "guides"}
                className="space-y-4"
              >
                <div id="policies-guides">
                  <ProductGuideSettings
                    key={`guides-${activeProductId}-${discardCount}`}
                    productId={activeProductId}
                    active={activeTab === 3 && activePolicySubTab === "guides"}
                    embedded
                    onBusyChange={setSavingGuides}
                    onDirtyChange={(d) => setSectionDirty("guides", d)}
                    onSaved={() => setSectionDirty("guides", false)}
                  />
                </div>
              </div>
            )}

            {/* 3. Partner Access */}
            {visitedPolicySubTabs.includes("access") && (
              <div
                role="tabpanel"
                id="policy-subpanel-access"
                aria-labelledby="policy-subtab-access"
                hidden={activePolicySubTab !== "access"}
                className="space-y-4"
              >
                <div id="policies-access">
                  <ProductPartnerAccessManagement
                    key={`access-${activeProductId}-${discardCount}`}
                    productId={activeProductId}
                    initialGroupId={initialGroupId}
                    embedded
                    onDirtyChange={(d) => setSectionDirty("access", d)}
                    onSaved={() => setSectionDirty("access", false)}
                  />
                </div>
              </div>
            )}

            {/* 4. Document Requirements */}
            {visitedPolicySubTabs.includes("documents") && (
              <div
                role="tabpanel"
                id="policy-subpanel-documents"
                aria-labelledby="policy-subtab-documents"
                hidden={activePolicySubTab !== "documents"}
                className="space-y-4"
              >
                <div id="policies-documents">
                  <ProductDocumentRequirementManagement
                    key={`docs-${activeProductId}-${discardCount}`}
                    initialProductId={activeProductId}
                    hideProductSelect
                    embedded
                    onDirtyChange={(d) => setSectionDirty("documents", d)}
                    onSaved={() => setSectionDirty("documents", false)}
                  />
                </div>
              </div>
            )}

            {/* 5. Booking Tags */}
            {visitedPolicySubTabs.includes("tags") && (
              <div
                role="tabpanel"
                id="policy-subpanel-tags"
                aria-labelledby="policy-subtab-tags"
                hidden={activePolicySubTab !== "tags"}
                className="space-y-4"
              >
                <div id="policies-tags">
                  <BookingTagManagement
                    key={`tags-${activeProductId}-${discardCount}`}
                    embedded
                    onSaved={() => { setSectionDirty("tags", false); if (!savingUnified) void refreshEditorMetadata(); }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 4: REVIEW & PUBLISH                                         */}
        {/* =============================================================== */}
        {activeProductId && visitedTabs.includes(4) && (
          <div role="tabpanel" id="product-panel-4" aria-labelledby="product-tab-4" hidden={activeTab !== 4} className="space-y-4">
            {/* Tour Meta Overview */}
            {product && (
              <div className="rounded-xl border border-border bg-card p-3.5 sm:p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-foreground">{product.localizedName ?? product.name}</h3>
                    {statusBadge(product.status)}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-mono uppercase bg-muted px-2 py-0.5 rounded text-foreground font-semibold">
                      {product.code}
                    </span>
                    <span>·</span>
                    <span>{product.category?.name ? translateUi(product.category.name) : ""}</span>
                    <span>·</span>
                    <span><LocalizedCode value={product.bookingUnit} /></span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleOpenPreview}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold h-7 px-2.5 rounded-lg border-border hover:bg-muted text-foreground cursor-pointer"
                    >
                      <Eye className="size-3.5 text-primary" />
                      <span><T source="Preview as Partner" /></span>
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Readiness Audit Card */}
            {readinessError ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                <T source="Publish checks could not be loaded. Please refresh and try again." />
                <Button type="button" variant="outline" size="sm" onClick={() => setReadinessRevision(value => value + 1)}>
                  <T source="Retry" />
                </Button>
              </div>
            ) : readinessRefreshing || !readiness ? (
              <TabLoadingSkeleton
                type="publish"
                title={translateUi(readinessRefreshing ? "Checking tour readiness requirements…" : "Loading publish checks…")}
                description={translateUi("Auditing pricing, translations, tour time slot schedules, and cover media...")}
              />
            ) : (() => {
              const totalChecks = 7;
              const blockedSectionsSet = new Set(readiness.blockers.map((b) => b.section));
              const passedChecks = readiness.readyToPublish ? totalChecks : Math.max(0, totalChecks - blockedSectionsSet.size);
              const scorePercent = readiness.readyToPublish ? 100 : Math.round((passedChecks / totalChecks) * 100);

              return (
                <div className="space-y-4">
                  {/* Readiness Progress Bar Card */}
                  <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          <T source="Publish readiness" />
                        </span>
                        <h4 className="text-sm sm:text-base font-bold text-foreground">
                          {readiness.readyToPublish
                            ? translateUi("Required publication checks passed")
                            : translateUi("{count} of {total} checks completed", { count: passedChecks, total: totalChecks })}
                        </h4>
                      </div>
                      <span
                        className={cn(
                          "px-3 py-1 rounded-full text-xs font-bold border",
                          readiness.readyToPublish
                            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30"
                            : "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30"
                        )}
                      >
                        {readiness.readyToPublish ? translateUi("Required checks passed") : <T source={"{value0}%"} values={{ value0: (scorePercent) }} />}
                      </span>
                    </div>

                    <div className="w-full bg-muted/60 h-2.5 rounded-full overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-500",
                          readiness.readyToPublish ? "bg-emerald-500" : "bg-amber-500"
                        )}
                        style={{ width: `${scorePercent}%` }}
                      />
                    </div>
                  </div>

                  {readiness.readyToPublish ? (
                    <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-b from-emerald-500/[0.08] via-emerald-500/[0.03] to-card p-4 sm:p-6 space-y-5 shadow-xs ring-1 ring-emerald-500/20">
                      <div className="flex items-start gap-3.5">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                          <CheckCircle2 className="size-6" />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm sm:text-base font-bold text-foreground">
                              <T source="Ready to publish" />
                            </h3>
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              <Sparkles className="size-2.5" />
                              <T source="Required checks passed" />
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-muted-foreground">
                            <T source="Required saved tour details, global prices, seasons and content passed publication checks. Partner access and optional rules must be reviewed separately." />
                          </p>
                        </div>
                      </div>

                      {/* Verified Checklist */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-emerald-500/20">
                        {[
                          { label: "Tour basics & location", icon: FileText },
                          { label: "Global default prices", icon: CircleDollarSign },
                          { label: "Seasons & tour time slots", icon: Calendar },
                          { label: "Content & translations", icon: Languages },
                          { label: "Photos & cover media", icon: ImageIcon },
                          { label: "Age ranges and option prices", icon: ShieldCheck },
                          { label: "Active options and choices", icon: Layers },
                        ].map(({ label, icon: Icon }) => (
                          <div key={label} className="flex items-center gap-2 text-xs text-foreground font-medium">
                            <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <Icon className="size-3.5 text-muted-foreground shrink-0" />
                            <span>{translateUi(label)}</span>
                          </div>
                        ))}
                      </div>

                      <div className="rounded-xl border border-border bg-muted/30 p-3 text-sm"><p><T source="Before sharing this tour, review Partner access, guide validity dates, document deadlines and cancellation rules for the intended Partner and tour time slot." /></p><div className="mt-2 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => openSection("access")}><T source="Review Partner access" /></Button><Button type="button" variant="outline" onClick={() => openSection("ageRules")}><T source="Review cancellation rules" /></Button></div></div>
                      {/* English Fallback Notice */}
                      {readiness.warnings && readiness.warnings.length > 0 && (
                        <div className="rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/5 dark:bg-[#d4af37]/10 p-3.5 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <Languages className="size-4 text-[#674d0d] dark:text-[#d4af37] shrink-0" />
                            <span className="text-xs font-bold text-foreground">
                              <T source="English fallback active" />
                            </span>
                            <span className="rounded-full bg-[#d4af37]/20 px-2 py-0.5 text-[10px] font-semibold text-[#674d0d] dark:text-[#d4af37]">
                              {Array.from(new Set(readiness.warnings.map((w) => w.locale?.toUpperCase()).filter(Boolean))).join(", ")}
                            </span>
                          </div>
                          <p className="text-[11px] sm:text-xs text-muted-foreground leading-relaxed">
                            <T source="Missing translations for other languages will automatically display English content to travelers. You can publish now and add more languages whenever ready." />
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-emerald-500/20">
                        {(product?.status === "DRAFT" ||
                          product?.status === "UNPUBLISHED") && (
                          <Button permission="tours.publish"
                            disabled={publishingBusy}
                            onClick={() => void handleStatusTransition("PUBLISHED")}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-2 px-5 shadow-xs"
                          >
                            <Sparkles className="size-4" />
                            <T source="Publish tour" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="size-4" />
                        </div>
                        <div>
                          <h3 className="text-xs sm:text-sm font-semibold text-foreground">
                            <T source="Complete these before publishing" />
                          </h3>
                          <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5">
                            <T source="The following sections require missing information before this tour can be published to the catalog." />
                          </p>
                        </div>
                      </div>

                      {/* English Fallback Notice */}
                      {readiness.warnings && readiness.warnings.length > 0 && (
                        <div className="rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/5 dark:bg-[#d4af37]/10 p-3.5 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <Languages className="size-4 text-[#674d0d] dark:text-[#d4af37] shrink-0" />
                            <span className="text-xs font-bold text-foreground">
                              <T source="English fallback active" />
                            </span>
                            <span className="rounded-full bg-[#d4af37]/20 px-2 py-0.5 text-[10px] font-semibold text-[#674d0d] dark:text-[#d4af37]">
                              {Array.from(new Set(readiness.warnings.map((w) => w.locale?.toUpperCase()).filter(Boolean))).join(", ")}
                            </span>
                          </div>
                          <p className="text-[11px] sm:text-xs text-muted-foreground leading-relaxed">
                            <T source="Missing translations for other languages will automatically display English content to travelers. You can publish now and add more languages whenever ready." />
                          </p>
                        </div>
                      )}

                      <div className="grid gap-2.5">
                        {[
                          { section: "basics", id: "basics", label: "Tour basics", icon: FileText },
                          { section: "content", id: "content", label: "Content & translations", icon: Languages },
                          { section: "media", id: "media", label: "Photos & gallery", icon: ImageIcon },
                          { section: "pricing", id: "pricing", label: "Base & partner rates", icon: CircleDollarSign },
                          { section: "options", id: "options", label: "Options & add-ons", icon: Sparkles },
                          { section: "ageRules", id: "ageRules", label: "Age rules & cancellation", icon: ShieldCheck },
                          { section: "availability", id: "availability", label: "Seasons & tour time slots", icon: Calendar },
                        ].map((item) => {
                          const blockers = readiness.blockers.filter((blocker) => blocker.section === item.section);
                          if (!blockers.length) return null;
                          const Icon = item.icon;
                          return (
                            <div key={item.section} className="rounded-xl border border-border bg-card p-3 sm:p-3.5 shadow-xs space-y-2.5">
                              <div className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="flex size-6 sm:size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                    <Icon className="size-3.5" />
                                  </div>
                                  <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
                                    {translateUi(item.label)}
                                  </span>
                                  <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive shrink-0">
                                    {blockers.length === 1
                                      ? translateUi("1 item missing")
                                      : translateUi("{count} items missing", { count: blockers.length })}
                                  </span>
                                </div>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openSection(item.id)}
                                  className="h-7 sm:h-8 gap-1 text-[11px] sm:text-xs font-semibold shrink-0"
                                >
                                  <T source="Fix now" />
                                  <ChevronRight className="size-3 rtl:rotate-180" />
                                </Button>
                              </div>
                              <ul className="space-y-1 ps-8 text-[11px] sm:text-xs text-muted-foreground">
                                {blockers.map((blocker, index) => (
                                  <li key={index} className="list-disc">
                                    <T source={blocker.message} />
                                    {blocker.locale && (
                                      <span className="ms-1 font-mono uppercase font-semibold text-foreground">
                                        ({blocker.locale.toUpperCase()})
                                      </span>
                                    )}
                                    {blocker.chargeUnit && (
                                      <span className="ms-1">· {localizedCode(blocker.chargeUnit, translateUi)}</span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Unpublish action if already published */}
            {product?.status === "PUBLISHED" && (
              <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-semibold text-destructive">
                    <T source="Unpublish tour" />
                  </p>
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    <T source="Temporarily take this tour offline from partner portals and customer bookings." />
                  </p>
                </div>
                <Button permission="tours.publish"
                  variant="destructive"
                  disabled={publishingBusy}
                  onClick={() => void handleStatusTransition("UNPUBLISHED")}
                  className="shrink-0"
                >
                  <T source="Unpublish Tour" />
                </Button>
              </div>
            )}


          </div>
        )}
      </div>
    </EditorDialog>

    {/* Quick Create Category Modal */}
    <DialogRoot open={createCategoryOpen} onOpenChange={setCreateCategoryOpen}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleCreateCategory}>
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-xl bg-[#d4af37]/15 text-[#674d0d] dark:text-[#d4af37] grid place-items-center">
                <Tag className="size-4" />
              </div>
              <div>
                <DialogTitle><T source="Create New Category" /></DialogTitle>
                <DialogDescription>
                  <T source="Add a new tour category. It will be immediately available in the dropdown." />
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <DialogBody className="space-y-4">
            {categoryError && (
              <div role="alert" className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" />
                <p>{translateUi(String(categoryError ?? ""))}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs sm:text-sm font-semibold text-foreground" htmlFor="new-cat-name">
                <T source="Category Name *" />
              </label>
              <Input
                id="new-cat-name"
                value={newCategoryName}
                minLength={2}
                maxLength={120}
                required
                placeholder={translateUi("e.g. Desert Adventures & Quad")}
                className="rounded-xl h-10 text-xs sm:text-sm"
                onChange={(e) => {
                  const val = e.target.value;
                  setNewCategoryName(val);
                  if (!newCategoryCodeTouched) {
                    setNewCategoryCode(toCodeSlug(val).replaceAll("-", "_"));
                  }
                }}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs sm:text-sm font-semibold text-foreground" htmlFor="new-cat-code">
                  <T source="Category Code" />
                </label>
                <span className="text-[11px] text-muted-foreground font-mono">
                  <T source="Auto-generated slug" />
                </span>
              </div>
              <Input
                id="new-cat-code"
                value={newCategoryCode}
                placeholder={translateUi("e.g. DESERT_ADVENTURES")}
                className="rounded-xl h-10 text-xs sm:text-sm font-mono uppercase"
                onChange={(e) => {
                  setNewCategoryCodeTouched(true);
                  setNewCategoryCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""));
                }}
              />
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={creatingCategory}
              onClick={() => setCreateCategoryOpen(false)}
            >
              <T source="Cancel" />
            </Button>
            <Button permission={isInitialNew ? "tours.create" : "tours.edit"}
              type="submit"
              disabled={creatingCategory || !newCategoryName.trim()}
              className="fp-primary-action gap-2 font-bold"
            >
              {creatingCategory ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              <span>{translateUi(creatingCategory ? "Creating category…" : "Create category")}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </DialogRoot>

    {activeProductId && (
      <PartnerPreviewDrawer
        productId={activeProductId}
        productName={product?.name ?? ""}
        productStatus={product?.status ?? "DRAFT"}
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        onFix={(section: FixSection) => {
          setPreviewOpen(false);
          openSection(section);
        }}
      />
    )}
    </>
  );
}
