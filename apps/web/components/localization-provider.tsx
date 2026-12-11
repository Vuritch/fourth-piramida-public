"use client";
import { ApiRequestError, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { createContext, startTransition, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, LoaderCircle, Search } from "lucide-react";

import { createUiTranslator, type UiTemplate } from "@fourth-piramida/localization";
import { cn } from "@/lib/utils";
import { saveRecoveryLocale } from "@/lib/recovery-locale";
import { clearLocalizedValidity, localizeValidity } from "@/lib/localized-validation";
import { LanguageSwitchTransition, type LanguageTransitionState } from "@/components/language-switch-transition";

export type LanguageOption = Readonly<{
  code: string;
  name: string;
  nativeName: string;
  direction: "LTR" | "RTL";
  isDefault: boolean;
}>;

export type LocaleMeta = Readonly<{
  flag: string;
  countryCode: string;
  region: string;
  label: string;
}>;

export function resolveLocaleMeta(code: string, fallbackName: string): LocaleMeta {
  let region = "";
  try { region = new Intl.Locale(code).region ?? ""; } catch { /* Unknown tags use a neutral icon. */ }
  const flag = /^[A-Z]{2}$/.test(region)
    ? String.fromCodePoint(...[...region].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65))
    : "🌐";
  const regionName = region ? new Intl.DisplayNames([code], { type: "region" }).of(region) ?? fallbackName : fallbackName;
  return { flag, countryCode: region || code.toUpperCase(), region: regionName, label: fallbackName };
}

export type LocalizationBootstrap = Readonly<{
  locale: string;
  defaultLocale: string;
  direction: "LTR" | "RTL";
  languages: LanguageOption[];
  messages: Record<string, string>;
  templates?: readonly UiTemplate[];
  catalogVersion?: string;
  partial?: boolean;
}>;

type LocalizationContextValue = LocalizationBootstrap & Readonly<{
  ready: boolean;
  isSwitchingLocale?: boolean;
  setLocale: (code: string) => Promise<void>;
  refreshLocalization: () => Promise<void>;
  t: (source: string, values?: Record<string, string | number>) => string;
}>;

const initial: LocalizationBootstrap = {
  locale: "und", defaultLocale: "und", direction: "LTR",
  languages: [],
  messages: {},
};

const LocalizationContext = createContext<LocalizationContextValue>({
  ...initial, ready: false, setLocale: async () => {}, refreshLocalization: async () => {}, t: (source) => source,
});

class LocalizationRequestError extends Error {
  readonly retryable: boolean;
  constructor(message: string, status: number, catalog = false) {
    super(message);
    this.name = "LocalizationRequestError";
    this.retryable = catalog && status === 409;
  }
}

async function completeCatalog(metadata: Omit<LocalizationBootstrap, "messages" | "templates">, signal: AbortSignal, priority: RequestPriority = "auto") {
  const catalog = await fetch(`/api/localization/catalog?${new URLSearchParams({
    locale: metadata.locale, version: metadata.catalogVersion ?? "" })}`, { cache: "default", signal, priority });
  if (!catalog.ok) throw new LocalizationRequestError("Could not load translations.", catalog.status, true);
  const { data } = await catalog.json() as { data: { messages: Record<string, string>; templates?: readonly UiTemplate[] } };
  return { ...metadata, ...data, partial: false };
}

async function getBootstrap(locale?: string): Promise<LocalizationBootstrap> {
  const query = locale ? `?locale=${encodeURIComponent(locale)}` : "";
  const signal = AbortSignal.timeout(10000);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(`/api/localization/metadata${query}`, { cache: "no-store", signal });
      if (!response.ok) throw new LocalizationRequestError("Could not load languages.", response.status);
      const { data: metadata } = await response.json() as { data: Omit<LocalizationBootstrap, "messages"> };
      return await completeCatalog(metadata, signal);
    } catch (error) {
      // Transport retries already belong to the shared client. Only restart the
      // metadata/catalog pair when the catalog version changed between reads.
      if (!(error instanceof LocalizationRequestError && error.retryable) || attempt === 1 || signal.aborted) throw error;
    }
  }
  throw new Error("Could not load translations.");
}

export function LocalizationProvider({ children, initialLocale, initialDirection, initialBootstrap }: Readonly<{
  children: ReactNode;
  initialLocale: string | null;
  initialDirection: "LTR" | "RTL";
  initialBootstrap: LocalizationBootstrap | null;
}>) {
  const router = useRouter();
  const [state, setState] = useState<LocalizationBootstrap>(initialBootstrap ?? { ...initial,
    locale: initialLocale ?? "und", direction: initialDirection });
  const [ready, setReady] = useState(Boolean(initialBootstrap));
  const [transition, setTransition] = useState<LanguageTransitionState | null>(null);
  const bootstrapRef = useRef(initialBootstrap);
  const requestSequence = useRef(0);
  const localeRef = useRef(state.locale);
  useEffect(() => { localeRef.current = state.locale; }, [state.locale]);
  useEffect(() => {
    if (initialBootstrap && initialBootstrap !== bootstrapRef.current) {
      bootstrapRef.current = initialBootstrap;
      requestSequence.current++;
      setState(previous => initialBootstrap.partial && !previous.partial && previous.locale === initialBootstrap.locale &&
        previous.catalogVersion === initialBootstrap.catalogVersion ? { ...previous, languages: initialBootstrap.languages } : initialBootstrap);
      setReady(true);
    }
  }, [initialBootstrap]);

  useEffect(() => {
    if (!state.partial) return;
    const controller = new AbortController();
    const sequence = requestSequence.current;
    const complete = () => completeCatalog(state, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]), "low")
      .catch(error => {
        if (!controller.signal.aborted && error instanceof LocalizationRequestError && error.retryable) return getBootstrap(state.locale);
        throw error;
      })
      .then(next => {
        if (controller.signal.aborted || requestSequence.current !== sequence || next.locale !== state.locale) return;
        startTransition(() => setState(current =>
          requestSequence.current === sequence && current.locale === state.locale ? next : current
        ));
      }).catch(() => undefined);
    void complete();
    // If the network returns later, complete the same page dictionary before the next task.
    const online = () => void complete();
    window.addEventListener("online", online);
    return () => { controller.abort(); window.removeEventListener("online", online); };
  }, [state]);

  useEffect(() => {
    if (initialBootstrap) return;
    let cancelled = false;
    getBootstrap(initialLocale ?? undefined)
      .then((next) => { if (!cancelled) {
        document.cookie = `fp_locale=${encodeURIComponent(next.locale)}; Path=/; Max-Age=31536000; SameSite=Lax`;
        document.cookie = `fp_dir=${next.direction.toLowerCase()}; Path=/; Max-Age=31536000; SameSite=Lax`;
        document.documentElement.lang = next.locale;
        document.documentElement.dir = next.direction.toLowerCase();
        setState(next); setReady(true);
      } })
      .catch(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [initialLocale, initialBootstrap]);

  useEffect(() => {
    document.documentElement.lang = state.locale;
    document.documentElement.dir = state.direction.toLowerCase();
  }, [state.locale, state.direction]);

  const setLocale = useCallback(async (code: string) => {
    if (code === state.locale) return;
    const sequence = ++requestSequence.current;

    const target = state.languages.find((lang) => lang.code === code);
    const meta = resolveLocaleMeta(code, target?.name ?? code);
    const transitionInfo: LanguageTransitionState = {
      targetLocale: code,
      targetName: target?.name ?? code,
      targetNativeName: target?.nativeName ?? code,
      targetFlag: meta.flag,
      targetDirection: target?.direction ?? "LTR",
      isExiting: false,
    };

    setTransition(transitionInfo);
    const startTime = performance.now();

    try {
      const next = await getBootstrap(code);
      if (next.locale !== code) throw new Error("That language is not available.");
      if (sequence !== requestSequence.current) return;
      try {
        const response = await fetch("/api/localization/preference", {
          method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ locale: code }),
        });
        if (!response.ok && response.status !== 401) throw new Error("Your language preference could not be saved. Please try again.");
      } catch (error) { if (!(error instanceof ApiRequestError && error.status === 401)) throw error; }
      if (sequence !== requestSequence.current) return;
      document.cookie = `fp_locale=${encodeURIComponent(code)}; Path=/; Max-Age=31536000; SameSite=Lax`;
      document.cookie = `fp_dir=${next.direction.toLowerCase()}; Path=/; Max-Age=31536000; SameSite=Lax`;
      document.documentElement.lang = next.locale;
      document.documentElement.dir = next.direction.toLowerCase();
      localeRef.current = next.locale;
      setState(next);
      router.refresh();

      const elapsed = performance.now() - startTime;
      if (elapsed < 450) {
        await new Promise((resolve) => setTimeout(resolve, 450 - elapsed));
      }

      if (sequence === requestSequence.current) {
        setTransition((prev) => (prev ? { ...prev, isExiting: true } : null));
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (sequence === requestSequence.current) {
          setTransition(null);
        }
      }
    } catch (error) {
      if (sequence === requestSequence.current) {
        setTransition(null);
      }
      throw error;
    }
  }, [router, state.locale, state.languages]);

  const t = useMemo(() => createUiTranslator(state.messages, state.templates, state.locale), [state.messages, state.templates, state.locale]);
  useEffect(() => {
    const control = (target: EventTarget | null) => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement ? target : null;
    const invalid = (event: Event) => { const field = control(event.target); if (field) localizeValidity(field, t); };
    const clear = (event: Event) => { const field = control(event.target); if (field) clearLocalizedValidity(field); };
    const reset = (event: Event) => { if (event.target instanceof HTMLFormElement) event.target.querySelectorAll("input, textarea, select").forEach(field => { const target = control(field); if (target) clearLocalizedValidity(target); }); };
    document.addEventListener("invalid", invalid, true); document.addEventListener("input", clear, true); document.addEventListener("change", clear, true); document.addEventListener("reset", reset, true);
    return () => { document.removeEventListener("invalid", invalid, true); document.removeEventListener("input", clear, true); document.removeEventListener("change", clear, true); document.removeEventListener("reset", reset, true); };
  }, [t]);
  useEffect(() => { try { saveRecoveryLocale(window.localStorage, state.locale, state.direction, t); } catch { /* Storage can be restricted. */ } }, [state.locale, state.direction, t]);
  const refreshLocalization = useCallback(async () => {
    const sequence = ++requestSequence.current;
    const next = await getBootstrap(localeRef.current);
    if (sequence === requestSequence.current) { setState(next); router.refresh(); }
  }, [router]);

  const isSwitchingLocale = Boolean(transition && !transition.isExiting);
  const value = useMemo(
    () => ({ ...state, ready, isSwitchingLocale, setLocale, refreshLocalization, t }),
    [state, ready, isSwitchingLocale, setLocale, refreshLocalization, t]
  );
  return (
    <LocalizationContext.Provider value={value}>
      {children}
      <LanguageSwitchTransition transition={transition} />
    </LocalizationContext.Provider>
  );
}

export function useLocalization(): LocalizationContextValue {
  return useContext(LocalizationContext);
}

export function useT(): LocalizationContextValue["t"] {
  return useLocalization().t;
}

export function T({ source, values }: Readonly<{
  source: string;
  values?: Record<string, string | number>;
}>) {
  const t = useT();
  return <>{t(source, values)}</>;
}

export type LanguageSwitcherProps = Readonly<{
  compact?: boolean;
  placement?: "bottom-end" | "top-end" | "bottom-start" | "top-start" | "auto";
  className?: string;
  triggerClassName?: string;
}>;

export function LanguageSwitcher({
  compact = false,
  placement = "auto",
  className,
  triggerClassName,
}: LanguageSwitcherProps) {
  const translateUi = useT();
  const { locale, defaultLocale, languages, direction, setLocale } = useLocalization();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [switchingCode, setSwitchingCode] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [resolvedPlacement, setResolvedPlacement] = useState<"top-end" | "bottom-end">("bottom-end");

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const currentLanguage = languages.find((lang) => lang.code === locale);
  const currentMeta = resolveLocaleMeta(locale, currentLanguage?.name ?? locale);
  const activeCode = locale === "und" ? (defaultLocale === "und" ? "en" : defaultLocale) : locale;
  const displayCode = (currentLanguage?.code ?? activeCode).toUpperCase();

  const filteredLanguages = useMemo(() => {
    if (!searchQuery.trim()) return languages;
    const q = searchQuery.toLowerCase().trim();
    return languages.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.nativeName.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q)
    );
  }, [languages, searchQuery]);

  const toggleDropdown = useCallback(() => {
    setIsOpen((prev) => {
      if (!prev) {
        if (placement === "auto" && containerRef.current) {
          const rect = containerRef.current.getBoundingClientRect();
          if (window.innerHeight - rect.bottom < 340 && rect.top > 340) {
            setResolvedPlacement("top-end");
          } else {
            setResolvedPlacement("bottom-end");
          }
        } else if (placement !== "auto") {
          setResolvedPlacement(placement === "top-start" || placement === "top-end" ? "top-end" : "bottom-end");
        }
        setSearchQuery("");
        setSwitchError(false);
        setFocusedIndex(-1);
      }
      return !prev;
    });
  }, [placement]);

  const handleSelect = useCallback(async (code: string) => {
    if (switchingCode !== null) return;
    setSwitchError(false);
    if (code === locale) {
      setIsOpen(false);
      return;
    }
    setIsOpen(false);
    setSwitchingCode(code);
    try {
      await setLocale(code);
    } catch {
      setSwitchError(true);
      setIsOpen(true);
    } finally {
      setSwitchingCode(null);
    }
  }, [locale, setLocale, switchingCode]);

  // Click outside and global Escape listeners
  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleGlobalKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    document.addEventListener("keydown", handleGlobalKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [isOpen]);

  // Keyboard navigation within listbox
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!isOpen) {
        if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleDropdown();
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % Math.max(1, filteredLanguages.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIndex((prev) =>
          prev <= 0 ? filteredLanguages.length - 1 : prev - 1
        );
      } else if (e.key === "Enter" && focusedIndex >= 0 && focusedIndex < filteredLanguages.length) {
        e.preventDefault();
        const selected = filteredLanguages[focusedIndex];
        if (selected) void handleSelect(selected.code);
      }
    },
    [filteredLanguages, focusedIndex, handleSelect, isOpen, toggleDropdown]
  );

  const placementClass =
    resolvedPlacement === "top-end"
      ? "bottom-full mb-2 origin-bottom-end"
      : "top-full mt-2 origin-top-end";

  return (
    <div
      ref={containerRef}
      className={cn("relative inline-block text-start", className)}
      onKeyDown={handleKeyDown}
    >
      {/* Trigger Button */}
      {compact ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={toggleDropdown}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-label={translateUi("Select language, currently {lang}", {
            lang: currentLanguage?.nativeName ?? locale,
          })}
          className={cn(
            "relative inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-all active:scale-95 group focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer shadow-2xs",
            "border-[#d4af37]/40 bg-background/90 text-foreground hover:border-[#d4af37] hover:bg-[#d4af37]/10",
            "dark:border-white/20 dark:bg-[#0c1427]/90 dark:text-white dark:hover:border-[#d4af37]/80 dark:hover:bg-[#16213b] dark:shadow-[0_0_12px_rgba(212,175,55,0.1)]",
            isOpen && "border-[#d4af37] ring-2 ring-[#d4af37]/30 dark:border-[#d4af37]",
            triggerClassName
          )}
        >
          {/* Label: Short uppercase code (e.g. EN, AR) */}
          <span className="font-mono font-bold uppercase tracking-wider text-xs">
            {displayCode}
          </span>

          {/* Subtle Chevron */}
          <ChevronDown
            className={cn(
              "size-3 text-[#8a6d1f] transition-transform duration-200 group-hover:text-[#8a6d1f] dark:text-[#f3d982] dark:group-hover:text-[#f3d982] shrink-0",
              isOpen && "rotate-180"
            )}
            aria-hidden="true"
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={toggleDropdown}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-label={translateUi("Select language, currently {lang}", {
            lang: currentLanguage?.nativeName ?? locale,
          })}
          className={cn(
            "relative inline-flex h-10 items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-all outline-none active:scale-95 group shadow-xs",
            "border-[#d4af37]/60 bg-white text-[#0b1329] hover:border-[#d4af37] hover:bg-[#fcfaf5] focus-visible:ring-2 focus-visible:ring-[#d4af37]/60",
            "dark:border-white/20 dark:bg-[#0c1427] dark:text-white dark:hover:bg-[#16213b] dark:hover:border-[#d4af37]",
            isOpen && "border-[#d4af37] ring-2 ring-[#d4af37]/40",
            triggerClassName
          )}
        >
          <span className="text-muted-foreground font-normal text-[11px] dark:text-white/70">
            <T source="Language" />:
          </span>
          <span className="text-base leading-none select-none">
            {currentMeta.flag}
          </span>
          <span className="font-mono font-bold text-[#0b1329] dark:text-white uppercase tracking-wider text-xs">
            {displayCode}
          </span>
          <ChevronDown
            className={cn(
              "size-3.5 text-[#8a6d1f] transition-transform duration-200 dark:text-[#f3d982]",
              isOpen && "rotate-180"
            )}
          />
        </button>
      )}

      {/* Modern Clean Popover Dropdown Menu */}
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={translateUi("Available languages")}
          className={cn(
            "absolute z-50 w-52 sm:w-56 max-w-[calc(100vw-1.5rem)] end-0",
            placementClass,
            "rounded-2xl border border-border/80 bg-popover/98 p-1.5 text-popover-foreground shadow-2xl backdrop-blur-xl ring-1 ring-black/5 dark:border-white/10 dark:bg-[#0c1427]/98 dark:shadow-[0_16px_40px_rgba(0,0,0,0.6)] dark:ring-white/10",
            "animate-in fade-in-0 zoom-in-95 duration-150 outline-none"
          )}
        >
          {switchError && (
            <div
              role="alert"
              className="mx-1 mb-1.5 rounded-xl border border-destructive/25 bg-destructive/10 p-2 text-xs text-rose-700 dark:text-rose-400"
            >
              <T source="The language could not be loaded. Your current language is unchanged. Select it again to retry." />
            </div>
          )}

          {/* Search Filter if more than 5 languages */}
          {languages.length > 5 && (
            <div className="relative px-1 mb-1.5">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setFocusedIndex(-1);
                }}
                placeholder={translateUi("Filter languages...")}
                className="w-full h-8 ps-8 pe-2.5 text-xs rounded-xl border border-border/70 bg-background/80 placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-[#d4af37]/60 dark:border-white/15 dark:bg-white/5 dark:text-white transition-all"
              />
            </div>
          )}

          {/* Options List */}
          <div className="space-y-0.5 max-h-72 overflow-y-auto">
            {filteredLanguages.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted-foreground">
                <T source="No languages found" />
              </div>
            ) : (
              filteredLanguages.map((language, index) => {
                const isSelected = language.code === locale;
                const isSwitching = switchingCode === language.code;
                const isFocused = focusedIndex === index;

                return (
                  <button
                    key={language.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => void handleSelect(language.code)}
                    disabled={switchingCode !== null}
                    onMouseEnter={() => setFocusedIndex(index)}
                    className={cn(
                      "w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-start transition-all cursor-pointer group outline-none select-none",
                      isSelected
                        ? "bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d982] font-semibold"
                        : isFocused
                        ? "bg-muted/80 text-foreground dark:bg-white/10 dark:text-white"
                        : "text-foreground hover:bg-muted/60 dark:text-white/90 dark:hover:bg-white/5"
                    )}
                  >
                    {/* Clean Language Row: Uppercase badge + Native name */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span data-slot="tab-badge"
                        className={cn(
                          "grid h-5.5 min-w-7 px-1.5 place-items-center rounded-md text-[10px] font-mono font-bold tracking-wider transition-colors shrink-0",
                          isSelected
                            ? "bg-[#8a6d1f]/15 text-[#8a6d1f] dark:bg-[#d4af37]/25 dark:text-[#f3d982]"
                            : "bg-muted text-muted-foreground group-hover:bg-muted/90 group-hover:text-foreground dark:bg-white/10 dark:text-white/70"
                        )}
                      >
                        {language.code.toUpperCase()}
                      </span>
                      <span
                        className={cn(
                          "text-xs leading-tight truncate",
                          isSelected ? "font-bold text-[#8a6d1f] dark:text-[#f3d982]" : "font-medium text-foreground"
                        )}
                      >
                        {language.nativeName}
                      </span>
                    </div>

                    {/* Right: Checkmark or Loading */}
                    <div className="flex items-center shrink-0">
                      {isSwitching ? (
                        <LoaderCircle className="size-3.5 animate-spin text-[#8a6d1f] dark:text-[#f3d982]" />
                      ) : isSelected ? (
                        <Check className="size-4 text-[#8a6d1f] dark:text-[#f3d982]" strokeWidth={2.5} />
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export const LanguageDropdown = LanguageSwitcher;
export { LanguageSwitchTransition, type LanguageTransitionState } from "@/components/language-switch-transition";
