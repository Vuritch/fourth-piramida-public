"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAdminLanguages } from "@/components/use-admin-languages";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Info,
  Languages,
  LoaderCircle,
  MapPin,
  Save,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/confirmation-provider";

type Locale = string;

type Product = Readonly<{ id: string; code: string; name: string; status: string; categoryId?: string }>;
type Category = Readonly<{ id: string; code: string; name: string }>;
type ProductTranslation = Readonly<{
  locale: string;
  name: string;
  shortDescription: string | null;
  highlights: readonly string[];
  included: readonly string[];
  notIncluded: readonly string[];
  pickupInformation: string | null;
  cancellationCopy: string | null;
  updatedAt?: string;
}>;
type CategoryTranslation = Readonly<{ locale: string; name: string }>;
type Readiness = Readonly<{
  productId: string;
  readyToPublish: boolean;
  blockers: readonly Readonly<{
    code: string;
    section: "basics" | "content" | "pricing" | "media" | "ageRules" | "options" | "availability";
    message: string;
    locale?: string;
  }>[];
  warnings?: readonly Readonly<{
    code: string;
    section: "basics" | "content" | "pricing" | "media" | "ageRules" | "options" | "availability";
    message: string;
    locale?: string;
  }>[];
}>;

type Draft = {
  name: string;
  shortDescription: string;
  highlights: string;
  included: string;
  notIncluded: string;
  pickupInformation: string;
  cancellationCopy: string;
};

const emptyDraft: Draft = {
  name: "",
  shortDescription: "",
  highlights: "",
  included: "",
  notIncluded: "",
  pickupInformation: "",
  cancellationCopy: "",
};

const textareaClass =
  "w-full rounded-xl border border-input bg-background p-3 text-xs sm:text-sm shadow-2xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-[#d4af37]/30 placeholder:text-muted-foreground/60";

function asDraft(translation: ProductTranslation | undefined, fallbackName: string): Draft {
  if (!translation) return { ...emptyDraft, name: fallbackName };
  return {
    name: translation.name,
    shortDescription: translation.shortDescription ?? "",
    highlights: translation.highlights.join("\n"),
    included: translation.included.join("\n"),
    notIncluded: translation.notIncluded.join("\n"),
    pickupInformation: translation.pickupInformation ?? "",
    cancellationCopy: translation.cancellationCopy ?? "",
  };
}

function lines(value: string): string[] {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

const readData = readApiData;

export function ProductContentManagement({
  onNavigate,
  initialProductId,
  hideProductSelect = false,
  canonicalName,
  expectedProductUpdatedAt,
  onReload,
}: Readonly<{
  onNavigate?: (view: "products" | "categories" | "pricing" | "media" | "components" | "ageRules" | "options" | "availability") => void;
  initialProductId?: string;
  canonicalName?: string;
  expectedProductUpdatedAt?: string | undefined;
  onReload?: () => void;
  hideProductSelect?: boolean;
}> = {}) {
  const translateUi = useT();
  const confirm = useConfirm();
  const languages = useAdminLanguages();
  const locales = languages.map((language) => language.code);
  const defaultLocale = languages.find((language) => language.isDefault)?.code;
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [locale, setLocale] = useState<Locale>("");

  useEffect(() => {
    if (defaultLocale && !locales.includes(locale)) setLocale(defaultLocale);
  }, [defaultLocale, locales, locale]);

  const [productTranslations, setProductTranslations] = useState<readonly ProductTranslation[]>([]);
  const [categoryTranslations, setCategoryTranslations] = useState<readonly CategoryTranslation[]>([]);
  const [loadedProductId, setLoadedProductId] = useState("");
  const [loadedCategoryId, setLoadedCategoryId] = useState("");
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft });
  const [categoryName, setCategoryName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      hideProductSelect && initialProductId
        ? fetch(`/api/platform/catalog/products/${encodeURIComponent(initialProductId)}`, { cache: "no-store" })
            .then(readData<Product>)
            .then((product) => [product])
        : fetch("/api/platform/catalog/products/lookup", { cache: "no-store" }).then(readData<readonly Product[]>),
      fetch("/api/platform/catalog/categories", { cache: "no-store" }).then(readData<readonly Category[]>),
    ])
      .then(([loadedProducts, loadedCategories]) => {
        if (!active) return;
        setProducts(loadedProducts);
        setCategories(loadedCategories);
        setProductId((current) => initialProductId || current || loadedProducts[0]?.id || "");
        setCategoryId(
          (current) =>
            current ||
            loadedProducts.find((item) => item.id === initialProductId)?.categoryId ||
            loadedCategories[0]?.id ||
            "",
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, translateUi("Unable to load catalog.")));
      });
    return () => {
      active = false;
    };
  }, [initialProductId, hideProductSelect, translateUi]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    setLoadedProductId("");
    setProductTranslations([]);
    fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/translations`, { cache: "no-store" })
      .then(readData<readonly ProductTranslation[]>)
      .then((rows) => {
        if (active) {
          setProductTranslations(rows);
          setLoadedProductId(productId);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, translateUi("Unable to load product content.")));
      });
    return () => {
      active = false;
    };
  }, [productId, translateUi]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    setReadiness(null);
    fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/readiness`, { cache: "no-store" })
      .then(readData<Readiness>)
      .then((result) => {
        if (active) setReadiness(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, translateUi("Unable to check readiness.")));
      });
    return () => {
      active = false;
    };
  }, [productId, translateUi]);

  useEffect(() => {
    if (!categoryId) return;
    let active = true;
    setLoadedCategoryId("");
    setCategoryTranslations([]);
    fetch(`/api/platform/catalog/categories/${encodeURIComponent(categoryId)}/translations`, { cache: "no-store" })
      .then(readData<readonly CategoryTranslation[]>)
      .then((rows) => {
        if (active) {
          setCategoryTranslations(rows);
          setLoadedCategoryId(categoryId);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, translateUi("Unable to load category translations.")));
      });
    return () => {
      active = false;
    };
  }, [categoryId, translateUi]);

  const product = products.find((item) => item.id === productId);
  const category = categories.find((item) => item.id === categoryId);
  const productEditable = loadedProductId === productId;
  const drafts = useRef(new Map<string, Draft>());
  const versions = useRef(new Map<string, string>());
  const dirtyLocales = useRef(new Set<string>());
  const draftRef = useRef<Draft>(draft);
  draftRef.current = draft;
  const draftKey = (code: string) => productId + ":" + code;
  useEffect(() => {
    if (!productEditable || !locale) return;
    const key = productId + ":" + locale;
    const row = productTranslations.find(item => item.locale === locale);
    if (!versions.current.has(key) && row?.updatedAt) versions.current.set(key, row.updatedAt);
    const next = drafts.current.get(key) ?? asDraft(productTranslations.find(item => item.locale === locale), locale === defaultLocale ? product?.name ?? "" : "");
    const value = locale === defaultLocale && canonicalName !== undefined ? { ...next, name: canonicalName } : next;
    drafts.current.set(key, value);
    draftRef.current = value;
    setDraft(value);
  }, [productEditable, productId, locale, productTranslations, product?.name, defaultLocale, canonicalName]);

  useEffect(() => {
    setCategoryName(
      categoryTranslations.find((item) => item.locale === locale)?.name ??
        (locale === defaultLocale ? category?.name ?? "" : ""),
    );
  }, [categoryTranslations, locale, category?.name, defaultLocale]);

  function updateDraft(key: keyof Draft, value: string) {
    const next = { ...draftRef.current, [key]: value };
    draftRef.current = next;
    drafts.current.set(draftKey(locale), next);
    dirtyLocales.current.add(locale);
    setDraft(next);
  }

  async function saveProduct(event?: FormEvent<HTMLFormElement>): Promise<boolean> {
    event?.preventDefault();
    if (!productId || !productEditable || !locale || saving) return false;
    drafts.current.set(draftKey(locale), { ...draftRef.current });
    const pending = [...new Set(dirtyLocales.current.size ? dirtyLocales.current : [locale])];
    const submitted = pending.map(code => ({ code, draft: { ...(drafts.current.get(draftKey(code)) ?? asDraft(productTranslations.find(item => item.locale === code), "")) } }));
    for (const item of submitted) {
      if (item.code === defaultLocale && canonicalName !== undefined) item.draft.name = canonicalName;
      if (item.draft.name.trim().length < 2 || item.draft.name.trim().length > 200) {
        setLocale(item.code);
        setError(translateUi("Tour name must be between 2 and 200 characters."));
        return false;
      }
      if (item.draft.shortDescription.trim().length > 500) {
        setLocale(item.code); setError(translateUi("Short description must be 500 characters or fewer.")); return false;
      }
    }
    setSaving(true); setError(null);
    try {
      for (const { code, draft: toSave } of submitted) {
        const saved = await readData<ProductTranslation>(await fetch(
          "/api/platform/catalog/products/" + encodeURIComponent(productId) + "/translations/" + encodeURIComponent(code),
          { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({
            name: toSave.name.trim(), shortDescription: toSave.shortDescription.trim() || null,
            ...(code === defaultLocale && expectedProductUpdatedAt ? { expectedProductUpdatedAt }
              : versions.current.has(draftKey(code)) ? { expectedUpdatedAt: versions.current.get(draftKey(code)) } : {}),
            ...(code === defaultLocale ? { expectedContent: (() => {
              const row = productTranslations.find(item => item.locale === code);
              return { shortDescription: row?.shortDescription ?? null, highlights: row?.highlights ?? [], included: row?.included ?? [],
                notIncluded: row?.notIncluded ?? [], pickupInformation: row?.pickupInformation ?? null, cancellationCopy: row?.cancellationCopy ?? null };
            })() } : {}),
            highlights: lines(toSave.highlights), included: lines(toSave.included), notIncluded: lines(toSave.notIncluded),
            pickupInformation: toSave.pickupInformation.trim() || null, cancellationCopy: toSave.cancellationCopy.trim() || null,
          }) },
        ));
        setProductTranslations(current => [...current.filter(item => item.locale !== code), saved]);
        if (saved.updatedAt) versions.current.set(draftKey(code), saved.updatedAt);
        const current = drafts.current.get(draftKey(code));
        const next = asDraft(saved, saved.name);
        if (current) for (const key of Object.keys(next) as (keyof Draft)[]) if (current[key] !== toSave[key] && !(key === "name" && code === defaultLocale && canonicalName !== undefined)) next[key] = current[key];
        drafts.current.set(draftKey(code), next);
        if (!current || Object.keys(toSave).every(key => key === "name" && code === defaultLocale && canonicalName !== undefined || current[key as keyof Draft] === toSave[key as keyof Draft])) dirtyLocales.current.delete(code);
        if (code === defaultLocale) setProducts(current => current.map(item => item.id === productId ? { ...item, name: saved.name } : item));
      }
      toast.success(translateUi("Tour content saved for all edited languages."));
      try { setReadiness(await readData<Readiness>(await fetch("/api/platform/catalog/products/" + encodeURIComponent(productId) + "/readiness", { cache: "no-store" }))); }
      catch { toast.warning(translateUi("Content saved. Refresh the publication checks before publishing.")); }
      return true;
    } catch (cause) {
      const message = requestErrorMessage(cause, translateUi("Unable to save tour content. Your language drafts are retained. Please try again."));
      setError(message); toast.error(message); return false;
    } finally { setSaving(false); }
  }

  const saveProductRef = useRef(saveProduct);
  saveProductRef.current = saveProduct;

  async function reloadLanguage() {
    if (!await confirm({ title: translateUi("Load latest language content?"),
      message: translateUi("This replaces the unsaved content for the selected language. Drafts in other languages are retained."),
      confirmLabel: translateUi("Load latest language content") })) return;
    try {
      const rows = await readData<readonly ProductTranslation[]>(await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/translations`, { cache: "no-store" }));
      const row = rows.find(item => item.locale === locale);
      const next = asDraft(row, locale === defaultLocale ? canonicalName ?? product?.name ?? "" : "");
      setProductTranslations(rows); drafts.current.set(draftKey(locale), next); draftRef.current = next; setDraft(next);
      if (row?.updatedAt) versions.current.set(draftKey(locale), row.updatedAt); else versions.current.delete(draftKey(locale));
      dirtyLocales.current.delete(locale); setError(null); onReload?.();
    } catch (cause) { setError(requestErrorMessage(cause, translateUi("Unable to load product content."))); }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!categoryId || loadedCategoryId !== categoryId || !locale) return;
    setError(null);
    setSaving(true);
    try {
      const response = await fetch(
        `/api/platform/catalog/categories/${encodeURIComponent(categoryId)}/translations/${locale}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: categoryName.trim() }),
        },
      );
      const saved = await readData<CategoryTranslation>(response);
      setCategoryTranslations((current) => [
        ...current.filter((item) => item.locale !== locale),
        saved,
      ]);
      if (locale === defaultLocale) {
        setCategories((current) =>
          current.map((item) => (item.id === categoryId ? { ...item, name: saved.name } : item)),
        );
      }
      toast.success(translateUi("{locale} category name saved.", { locale: locale.toUpperCase() }));
      if (productId) {
        const updatedReadiness = await fetch(
          `/api/platform/catalog/products/${encodeURIComponent(productId)}/readiness`,
          { cache: "no-store" },
        ).then(readData<Readiness>);
        setReadiness(updatedReadiness);
      }
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to save category translation."));
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const currentLanguageMeta = languages.find((item) => item.code === locale);
  const currentDirection = currentLanguageMeta?.direction.toLowerCase() as "ltr" | "rtl" | undefined;

  return (
    <div className="space-y-4">
      {/* Product Selection if not hidden */}
      {!hideProductSelect && (
        <Card className="rounded-2xl border-[#e5e0d2] dark:border-white/10">
          <CardHeader className="p-4 sm:p-5">
            <CardTitle><T source="Content and translations" /></CardTitle>
            <CardDescription><T source="Write each language separately. Names in the default language stay in sync with the catalog." /></CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
            <label className="space-y-1 text-sm font-medium">
              <span><T source="Product" /></span>
              <Select
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-xs outline-none"
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
              >
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {<T source={item.name} />} ({item.code})
                  </option>
                ))}
              </Select>
            </label>
          </CardContent>
        </Card>
      )}

      {/* Language Switcher Pill Strip */}
      <div className="flex items-center gap-2 rounded-2xl border border-[#e5e0d2] bg-white p-2 shadow-xs dark:border-white/10 dark:bg-white/5">
        <div className="flex shrink-0 items-center gap-1.5 px-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          <Languages className="size-4 text-[#d4af37]" />
          <span className="hidden sm:inline"><T source="Language" />:</span>
        </div>
        <div
          role="tablist"
          aria-label={translateUi("Content translation languages")}
          className="flex flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {languages.map((item) => {
            const isSelected = item.code === locale;
            const hasTranslation = productTranslations.some(
              (pt) => pt.locale === item.code && (Boolean(pt.name) || Boolean(pt.shortDescription)),
            );
            return (
              <button
                key={item.code}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setLocale(item.code)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]",
                  isSelected
                    ? "fp-selected-control shadow-xs font-bold"
                    : "text-[#5a6378] hover:bg-[#d4af37]/10 hover:text-[#674d0d] dark:text-white/70 dark:hover:bg-[#d4af37]/15 dark:hover:text-[#f3d982]",
                )}
              >
                <span>{item.nativeName}</span>
                <span className="font-mono text-xs uppercase">({item.code})</span>
                {item.isDefault && (
                  <span data-slot="tab-badge" className="rounded-full bg-[#d4af37]/25 px-1.5 py-0.5 text-[11px] font-bold text-[#0b1329]">
                    <T source="Default" />
                  </span>
                )}
                {hasTranslation && !item.isDefault && (
                  <span data-slot="tab-dot" className="size-1.5 rounded-full bg-emerald-500" title={translateUi("Translated")} />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs sm:text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{translateUi(String(error ?? ""))}</span>
          {productEditable && <Button type="button" variant="outline" disabled={saving} onClick={() => void reloadLanguage()}><T source="Load latest language content" /></Button>}
        </div>
      ) : null}

      {!hideProductSelect && product && readiness?.productId === productId && !readiness.readyToPublish ? (
        <Card className="rounded-2xl border-amber-500/30 bg-amber-500/5">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs sm:text-sm font-bold text-amber-700 dark:text-amber-400">
              <T source="Items needing attention before publishing: {count}." values={{ count: readiness.blockers.length }} />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <ul className="space-y-1.5 text-xs">
              {readiness.blockers.map((blocker, index) => (
                <li
                  key={`${blocker.code}-${blocker.locale ?? index}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background p-2.5"
                >
                  <span className="font-medium">{<T source={blocker.message} />}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs rounded-full border-[#e5e0d2] dark:border-white/15"
                    onClick={() => {
                      if (blocker.section === "content" && blocker.locale && locales.includes(blocker.locale)) {
                        setLocale(blocker.locale);
                      } else if (blocker.section === "pricing") {
                        onNavigate?.(blocker.code === "COMPONENT_PRICE_MISSING" ? "components" : "pricing");
                      } else if (blocker.section === "media") {
                        onNavigate?.("media");
                      } else if (blocker.section === "ageRules") {
                        onNavigate?.("ageRules");
                      } else if (blocker.section === "options") {
                        onNavigate?.("options");
                      } else if (blocker.section === "availability") {
                        onNavigate?.("availability");
                      } else if (blocker.section === "basics") {
                        onNavigate?.("categories");
                      }
                    }}
                  >
                    <T source="Open" /> {blocker.section}
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {product ? (
        <form
          id="product-content-form"
          ref={(node) => {
            if (node) {
              (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () =>
                saveProductRef.current();
            }
          }}
          onSubmit={saveProduct}
          className="space-y-4"
        >
          {product?.status === "ARCHIVED" && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-700 dark:text-amber-400 font-medium">
              <Info className="size-4 shrink-0" />
              <span><T source="Archived tour · Edits will be preserved." /></span>
            </div>
          )}

          {/* Section 1: Overview & Story */}
          <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center gap-2.5 border-b border-[#e5e0d2] pb-3 dark:border-white/10">
              <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#674d0d] dark:text-[#d4af37]">
                <FileText className="size-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0b1329] dark:text-white">
                  <T source="Tour overview & story" />
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T source="Primary title and summary displayed on tour cards, search results, and public listings." />
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <label className="space-y-1.5 text-xs sm:text-sm font-semibold block">
                <div className="flex items-center justify-between">
                  <span className="text-[#0b1329] dark:text-white"><T source="Product name" /> *</span>
                  <span className="font-mono text-[10px] text-muted-foreground uppercase bg-muted/80 px-2 py-0.5 rounded-md">
                    {locale}
                  </span>
                </div>
                <Input
                  value={locale === defaultLocale && canonicalName !== undefined ? canonicalName : draft.name}
                  readOnly={locale === defaultLocale && canonicalName !== undefined}
                  onChange={(event) => updateDraft("name", event.target.value)}
                  required
                  minLength={2}
                  maxLength={200}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("e.g. Nile Dinner Cruise with Live Show")}
                  className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                />
                {locale === defaultLocale && canonicalName !== undefined && <span className="block text-xs font-normal text-muted-foreground"><T source="Edit the source-language tour name in Tour basics. It stays synchronized here." /></span>}
              </label>

              <label className="space-y-1.5 text-xs sm:text-sm font-semibold block">
                <div className="flex items-center justify-between">
                  <span className="text-[#0b1329] dark:text-white"><T source="Short description" /></span>
                  <span className="text-[11px] text-muted-foreground font-normal">
                    <T source="Summary for search cards and listings" />
                  </span>
                </div>
                <textarea
                  className={textareaClass}
                  rows={3}
                  value={draft.shortDescription}
                  onChange={(event) => updateDraft("shortDescription", event.target.value)}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("A brief summary of what makes this experience special...")}
                />
              </label>
            </div>
          </div>

          {/* Section 2: Features & Inclusions (Highlights, Included, Not Included) */}
          <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e0d2] pb-3 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#674d0d] dark:text-[#d4af37]">
                  <Sparkles className="size-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0b1329] dark:text-white">
                    <T source="Highlights, inclusions & exclusions" />
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    <T source="Enter one item per line. These render as clear bullet lists on the customer booking page." />
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-muted/80 px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground uppercase">
                <T source="One item per line" />
              </span>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {/* Highlights */}
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.02] p-3.5 space-y-2 dark:border-amber-500/20">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                  <Sparkles className="size-3.5 text-amber-500" />
                  <T source="Highlights" />
                </div>
                <textarea
                  className={textareaClass}
                  rows={4}
                  value={draft.highlights}
                  onChange={(event) => updateDraft("highlights", event.target.value)}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("Buffet dinner\nTannoura folk show\nPanoramic views")}
                />
              </div>

              {/* Included */}
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.02] p-3.5 space-y-2 dark:border-emerald-500/20">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="size-3.5 text-emerald-500" />
                  <T source="Included" />
                </div>
                <textarea
                  className={textareaClass}
                  rows={4}
                  value={draft.included}
                  onChange={(event) => updateDraft("included", event.target.value)}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("Hotel pickup\nOpen buffet\nLive entertainment")}
                />
              </div>

              {/* Not Included */}
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.02] p-3.5 space-y-2 dark:border-rose-500/20">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 dark:text-rose-300">
                  <XCircle className="size-3.5 text-rose-500" />
                  <T source="Not included" />
                </div>
                <textarea
                  className={textareaClass}
                  rows={4}
                  value={draft.notIncluded}
                  onChange={(event) => updateDraft("notIncluded", event.target.value)}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("Alcoholic beverages\nPersonal tips\nOptional souvenirs")}
                />
              </div>
            </div>
          </div>

          {/* Section 3: Logistics & Policies */}
          <div className="rounded-2xl border border-[#e5e0d2] bg-white p-4 sm:p-6 shadow-xs space-y-4 dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center gap-2.5 border-b border-[#e5e0d2] pb-3 dark:border-white/10">
              <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#674d0d] dark:text-[#d4af37]">
                <MapPin className="size-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0b1329] dark:text-white">
                  <T source="Pickup & cancellation details" />
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T source="Logistical instructions provided on traveler vouchers and confirmations." />
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1.5 text-xs sm:text-sm font-semibold block">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0b1329] dark:text-white">
                  <MapPin className="size-3.5 text-[#d4af37]" />
                  <T source="Pickup information" />
                </div>
                <textarea
                  className={textareaClass}
                  rows={3}
                  value={draft.pickupInformation}
                  onChange={(event) => updateDraft("pickupInformation", event.target.value)}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("Pickup instructions, hotel pickup details, and dock tour time slot information...")}
                />
              </label>

              <label className="space-y-1.5 text-xs sm:text-sm font-semibold block">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0b1329] dark:text-white">
                  <ShieldCheck className="size-3.5 text-[#d4af37]" />
                  <T source="Cancellation policy copy" />
                </div>
                <textarea
                  className={textareaClass}
                  rows={3}
                  value={draft.cancellationCopy}
                  onChange={(event) => updateDraft("cancellationCopy", event.target.value)}
                  disabled={!productEditable}
                  dir={currentDirection}
                  placeholder={translateUi("Public guest-facing cancellation and refund terms...")}
                />
              </label>
            </div>
          </div>

          {/* Language Info Note & Save Action */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#e5e0d2] bg-white p-4 shadow-xs dark:border-white/10 dark:bg-white/5">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Languages className="size-4 text-[#d4af37]" />
              <span>
                <T
                  source="Editing language: {name} ({code})"
                  values={{
                    name: currentLanguageMeta?.nativeName ?? locale,
                    code: locale.toUpperCase(),
                  }}
                />
              </span>
            </div>
            {!hideProductSelect && (
              <Button permission="tours.edit"
                type="submit"
                disabled={saving || !productEditable}
                className="fp-primary-action gap-2 rounded-full px-6 font-bold shadow-xs shrink-0"
              >
                {saving ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                <T source="Save content" />
              </Button>
            )}
          </div>
        </form>
      ) : (
        <Card className="rounded-2xl border-[#e5e0d2] dark:border-white/10">
          <CardContent className="p-6 text-sm text-muted-foreground">
            <T source="Create a product to add content." />
          </CardContent>
        </Card>
      )}

      {/* Category Translations (Optional) - Only on platform-wide management */}
      {!hideProductSelect && (
        <details className="rounded-2xl border border-[#e5e0d2] bg-white overflow-hidden dark:border-white/10 dark:bg-white/5">
          <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-xs font-bold text-[#0b1329] hover:bg-muted/30 select-none transition-colors dark:text-white">
            <span className="flex items-center gap-2">
              <Languages className="size-4 text-[#d4af37]" />
              <T source="Category translations (optional)" />
            </span>
            <span className="text-[11px] font-mono text-muted-foreground uppercase">{locale}</span>
          </summary>
          <div className="border-t border-[#e5e0d2] p-4 bg-background dark:border-white/10">
            <p className="text-xs text-muted-foreground mb-3">
              <T source="Keep category labels translated independently from products." />
            </p>
            {category ? (
              <form onSubmit={saveCategory} className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                <label className="space-y-1.5 text-xs font-semibold">
                  <span className="text-muted-foreground"><T source="Category" /></span>
                  <Select
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs outline-none"
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                  >
                    {categories.map((item) => (
                      <option key={item.id} value={item.id}>
                        {<T source={item.name} />}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="space-y-1.5 text-xs font-semibold">
                  <span className="text-muted-foreground">
                    {locale.toUpperCase()} <T source="name" />
                  </span>
                  <Input
                    value={categoryName}
                    onChange={(event) => setCategoryName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={120}
                    dir={currentDirection}
                    className="rounded-xl h-10 text-xs"
                  />
                </label>
                <Button permission="tours.edit"
                  type="submit"
                  disabled={saving || loadedCategoryId !== categoryId}
                  className="fp-primary-action rounded-full px-5 font-bold w-full sm:w-auto text-xs"
                >
                  {saving ? <LoaderCircle className="size-3.5 animate-spin mr-1.5" /> : null}
                  {saving ? <T source="Saving…" /> : <T source="Save name" />}
                </Button>
              </form>
            ) : (
              <p className="text-xs text-muted-foreground"><T source="Create a category to add translations." /></p>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
