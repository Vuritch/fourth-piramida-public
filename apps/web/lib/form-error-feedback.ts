"use client";
import { requestErrorMessage } from "./api-fetch";


import { toast } from "@/components/ui/toast";

export type FieldErrorRule = {
  pattern: RegExp | string;
  selector: string;
  section?: number | null;
  /** Optional nested accordion or container to open (e.g. details[open], documents, pickup) */
  openNested?: (() => void) | string;
};

export type FormErrorOptions = {
  /** The error object or string */
  error: unknown;
  /** Translation function, e.g. useT() or translateUi */
  translate: (key: string, values?: Record<string, string | number>) => string;
  /** Optional toast title */
  title?: string;
  /** Explicit target selector if known */
  targetSelector?: string | null;
  /** Explicit target section index if known */
  targetSection?: number | null;
  /** Callback to switch or open an accordion section */
  openSection?: (section: number) => void;
  /** List of rules to match error text against selectors/sections */
  fieldRules?: readonly FieldErrorRule[];
  /** Fallback user-friendly message if error is empty or generic */
  fallbackMessage?: string;
  /** Toast duration in ms, default 6500 */
  duration?: number;
  /** Whether to show the 'Go to error' action button in the toast. Defaults to true when a target or section is present. Pass false on simple/short forms. */
  showAction?: boolean;
};

export type FormErrorResult = {
  rawMessage: string;
  translatedMessage: string;
  targetSelector: string | null;
  targetSection: number | null;
};

/**
 * Smoothly scrolls to a field, brings it into focus, and applies an attention-grabbing pulse effect.
 */
export function highlightAndScrollToField(
  target: HTMLElement | string,
  options?: {
    block?: ScrollLogicalPosition;
    focus?: boolean;
    pulseDurationMs?: number;
  },
): boolean {
  if (typeof window === "undefined") return false;

  const element =
    typeof target === "string"
      ? (document.querySelector<HTMLElement>(target) ?? null)
      : target;

  if (!element) return false;

  // If inside a closed <details>, ensure it's open
  const parentDetails = element.closest("details");
  if (parentDetails && !parentDetails.open) {
    parentDetails.open = true;
  }

  // Smooth scroll - prefer scrolling custom dialog-body or overflow containers directly
  const scrollContainer =
    element.closest<HTMLElement>('[data-slot="dialog-body"]') ??
    element.closest<HTMLElement>(".overflow-y-auto") ??
    element.closest<HTMLElement>('[role="dialog"]');

  const block = options?.block ?? "center";

  if (scrollContainer && scrollContainer.scrollHeight > scrollContainer.clientHeight) {
    const containerRect = scrollContainer.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    let targetOffsetFromTop: number;
    if (block === "start") {
      targetOffsetFromTop = 20;
    } else if (block === "end") {
      targetOffsetFromTop = Math.max(20, scrollContainer.clientHeight - elementRect.height - 20);
    } else {
      // center vertically
      targetOffsetFromTop = Math.max(20, (scrollContainer.clientHeight - elementRect.height) / 2);
    }
    const offset =
      scrollContainer.scrollTop +
      (elementRect.top - containerRect.top) -
      targetOffsetFromTop;
    scrollContainer.scrollTo({ top: Math.max(0, offset), behavior: "smooth" });
  } else {
    element.scrollIntoView({
      behavior: "smooth",
      block,
      inline: "nearest",
    });
  }

  // Focus with a small delay so browser focus logic does not abort smooth scroll
  if (options?.focus !== false) {
    const focusable =
      element.querySelector<HTMLElement>("input, select, textarea, button") ?? element;
    if (typeof focusable.focus === "function") {
      const activeElement = document.activeElement;
      window.setTimeout(() => {
        if (document.activeElement !== activeElement) return;
        try {
          focusable.focus({ preventScroll: true });
        } catch {
          // ignore focus errors in older browsers
        }
      }, 150);
    }
  }

  // Visual pulse highlight
  element.classList.remove("form-error-highlight");
  // Force reflow
  void element.offsetWidth;
  element.classList.add("form-error-highlight");

  const duration = options?.pulseDurationMs ?? 2500;
  window.setTimeout(() => {
    element.classList.remove("form-error-highlight");
  }, duration);

  return true;
}

/**
 * Universal Form Error Handler:
 * 1. Formats and localizes error message.
 * 2. Matches error message to field selector and section.
 * 3. Shows modern floating toast with interactive "Go to error" action.
 * 4. Automatically opens the section, scrolls to the field, focuses, and highlights it.
 */
export function reportFormError(options: FormErrorOptions): FormErrorResult {
  const {
    error,
    translate,
    title,
    openSection,
    fieldRules = [],
    fallbackMessage = "Unable to complete request. Please check form fields and retry.",
    duration = 6500,
  } = options;

  let rawMessage =
    requestErrorMessage(error, typeof error === "string"
        ? error
        : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
          ? error.message
          : fallbackMessage);

  if (!rawMessage || !rawMessage.trim()) {
    rawMessage = fallbackMessage;
  }

  let targetSelector = options.targetSelector ?? null;
  let targetSection = options.targetSection ?? null;
  let openNested: (() => void) | string | undefined;

  // Match against fieldRules if selector is not explicitly provided
  if (!targetSelector && fieldRules.length > 0) {
    for (const rule of fieldRules) {
      const matches =
        typeof rule.pattern === "string"
          ? rawMessage.toLowerCase().includes(rule.pattern.toLowerCase())
          : rule.pattern.test(rawMessage);

      if (matches) {
        targetSelector = rule.selector;
        if (targetSection === null && rule.section !== undefined) {
          targetSection = rule.section;
        }
        if (rule.openNested) {
          openNested = rule.openNested;
        }
        break;
      }
    }
  }

  const translatedMessage = translate(rawMessage);

  const performNavigation = () => {
    if (targetSection !== null && targetSection !== undefined && openSection) {
      openSection(targetSection);
    }
    if (typeof openNested === "function") {
      openNested();
    } else if (typeof openNested === "string" && typeof document !== "undefined") {
      const details = document.querySelector<HTMLDetailsElement>(openNested);
      if (details) details.open = true;
    }

    if (targetSelector) {
      // Allow accordion / section DOM transition to start (and exceed EditorSection's 70ms auto-scroll)
      const selector = targetSelector;
      const activeElement = document.activeElement;
      requestAnimationFrame(() => {
        window.setTimeout(() => {
          if (document.activeElement === activeElement) highlightAndScrollToField(selector);
        }, 120);
      });
    }
  };

  // Perform navigation immediately
  if (targetSelector || targetSection !== null) {
    performNavigation();
  }

  // Show modern floating toast popup
  const shouldShowAction =
    options.showAction !== false && Boolean(targetSelector || targetSection !== null || openSection);

  const toastId = `form-err-${title ?? "error"}-${rawMessage}`;

  toast.error(translatedMessage, {
    id: toastId,
    title: title ? translate(title) : undefined,
    duration,
    action: shouldShowAction && targetSelector
      ? {
          label: translate("Go to error"),
          onClick: performNavigation,
        }
      : undefined,
  });

  return {
    rawMessage,
    translatedMessage,
    targetSelector,
    targetSection,
  };
}

/**
 * Utility to match an error message against field rules and find the target selector.
 */
export function findFormErrorTargetSelector(
  error: unknown,
  fieldRules?: readonly FieldErrorRule[],
): string | null {
  if (!fieldRules || fieldRules.length === 0) return null;
  const rawMessage =
    requestErrorMessage(error, typeof error === "string"
        ? error
        : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
          ? error.message
          : "");

  if (!rawMessage) return null;

  for (const rule of fieldRules) {
    const matches =
      typeof rule.pattern === "string"
        ? rawMessage.toLowerCase().includes(rule.pattern.toLowerCase())
        : rule.pattern.test(rawMessage);

    if (matches) {
      return rule.selector;
    }
  }

  return null;
}

