"use client";
import { refreshAfterSave } from "@/lib/saved-refresh";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";

import { useEffect, useMemo, useRef, useState, memo, useCallback, type ChangeEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  History,
  Info,
  Languages,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";

import { smoothScrollToTop } from "@/components/ui/pagination";

import {
  T,
  resolveLocaleMeta,
  useLocalization,
  useT,
} from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { isLanguageCode, maxLanguageCodeLength } from "@fourth-piramida/localization";
import { inspectTranslationImport, type TranslationImport, type TranslationImportValidation } from "@/lib/localization-import";
import { cn } from "@/lib/utils";
import { uiDateTimeFormat, languageDisplayName  } from "@/lib/locale-format";

type Language = Readonly<{
  code: string;
  name: string;
  nativeName: string;
  direction: "LTR" | "RTL";
  isEnabled: boolean;
  isDefault: boolean;
  isSource: boolean;
  requireBusinessContent: boolean;
}>;

type Entry = Readonly<{
  id: string;
  source: string;
  translation: string | null;
  expectedValue?: string | null;
  needsReview?: boolean;
  usesBuiltIn?: boolean;
  reviewedSource?: boolean;
}>;

type Catalog = Readonly<{
  language: Language;
  total: number;
  translated: number;
  completenessPercent: number;
  identicalToSource: number;
  ready?: number;
  builtIn?: number;
  fallback?: number;
  reviewRequired?: number;
  scriptOnly?: number;
  businessCoverage: Readonly<{ totalProducts: number; totalCategories: number;
    missingProducts: number; missingCategories: number; complete: boolean }>;
  matchingTotal: number;
  page: number;
  pageSize: number;
  entries: readonly Entry[];
}>;

const readData = readApiData;

async function readTranslationFile(file: File, locale: string) {
  if (file.size < 256 * 1024 || typeof Worker === "undefined") return inspectTranslationImport(await file.text(), locale);
  try {
    const worker = new Worker(new URL("../lib/localization-import.worker.ts", import.meta.url), { type: "module" });
    try {
      return await new Promise<ReturnType<typeof inspectTranslationImport>>((resolve, reject) => {
        worker.onmessage = (event) => event.data?.error === "read" ? reject(new Error("Invalid JSON file.")) : resolve(event.data);
        worker.onerror = reject;
        worker.postMessage({ file, locale });
      });
    } finally { worker.terminate(); }
  } catch {
    return inspectTranslationImport(await file.text(), locale);
  }
}

type MessageRowProps = {
  entry: Entry;
  currentDirection?: string | undefined;
  currentNativeName?: string | undefined;
  draft?: { value: string; source: string; expectedValue: string | null } | undefined;
  isSaving: boolean;
  busy: boolean;
  catalogLoading: boolean;
  translateUi: (text: string, values?: Record<string, string | number>) => string;
  onDraftChange: (id: string, value: string, source: string, expectedValue: string | null) => void;
  onSave: (entry: Entry) => void;
  onApproveSource: (entry: Entry) => void;
  onShowHistory: (entry: Entry) => void;
  onResetExpected: (id: string) => void;
};

const MessageRow = memo(function MessageRow({
  entry,
  currentDirection,
  currentNativeName,
  draft,
  isSaving,
  busy,
  catalogLoading,
  translateUi,
  onDraftChange,
  onSave,
  onApproveSource,
  onShowHistory,
  onResetExpected,
}: MessageRowProps) {
  const isModified = Boolean(
    draft?.value.trim() &&
    draft.value.trim() !== entry.translation
  );
  const hasExpectedMismatch = Boolean(
    draft && draft.expectedValue !== (entry.expectedValue ?? null)
  );

  return (
    <div className="grid gap-3 rounded-xl border border-border/70 bg-card p-3 sm:p-3.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_auto] md:items-center transition-all hover:border-border hover:shadow-2xs">
      {/* Source copy */}
      <div className="min-w-0 space-y-1">
        <p data-localization-source className="text-xs font-semibold text-foreground leading-snug">
          {entry.source}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <details className="text-[10px] text-muted-foreground font-mono">
            <summary className="cursor-pointer hover:text-foreground"><T source="Message details" /></summary>
            <code className="text-[10px] bg-muted/60 px-1 py-0.5 rounded mt-0.5 inline-block">{entry.id}</code>
          </details>
          {entry.usesBuiltIn && (
            <span className="text-[10px] text-muted-foreground">
              <T source="Built-in translation" />
            </span>
          )}
          {entry.reviewedSource && <span className="text-[10px] text-muted-foreground"><T source="Source text approved" /></span>}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => onShowHistory(entry)}
            className="h-6 px-1.5 text-[11px] gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <History className="size-3" />
            <T source="Translation history" />
          </Button>
        </div>
      </div>

      {/* Target Translation Input */}
      <div className="min-w-0 space-y-1.5">
        <Input
          dir={currentDirection?.toLowerCase()}
          className="h-8.5 text-xs bg-background/80 rounded-xl"
          aria-label={translateUi("Translation for {source}", { source: entry.source })}
          disabled={catalogLoading || busy}
          value={draft?.value ?? entry.translation ?? ""}
          onChange={(e) =>
            onDraftChange(entry.id, e.target.value, entry.source, entry.expectedValue ?? null)
          }
          placeholder={translateUi("Type translation in {lang}...", {
            lang: currentNativeName ?? "",
          })}
        />
        {entry.needsReview && !isModified && (
          <Button
            permission="languages.edit"
            size="sm"
            variant="outline"
            disabled={busy || catalogLoading}
            onClick={() => onApproveSource(entry)}
          >
            <T source="Approve matching source text" />
          </Button>
        )}
        {hasExpectedMismatch && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs space-y-1">
            <p className="font-semibold text-foreground"><T source="Current saved translation" /></p>
            <p dir={currentDirection?.toLowerCase()} className="text-muted-foreground whitespace-pre-wrap">{entry.translation ?? translateUi("Not translated")}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || catalogLoading}
              onClick={() => onResetExpected(entry.id)}
              className="h-7 text-xs rounded-lg mt-1 cursor-pointer"
            >
              <T source="Review current value and keep my draft" />
            </Button>
          </div>
        )}
      </div>

      {/* Save Button */}
      <Button
        permission="languages.edit"
        size="sm"
        variant={isModified ? "default" : "outline"}
        disabled={catalogLoading || busy || !draft?.value.trim() || !isModified}
        onClick={() => onSave(entry)}
        className={cn(
          "h-8.5 rounded-xl px-3 text-xs font-semibold shrink-0 cursor-pointer shadow-2xs",
          isModified && "fp-primary-action font-bold"
        )}
      >
        {isSaving ? (
          <LoaderCircle className="size-3.5 animate-spin" />
        ) : (
          <T source="Save" />
        )}
      </Button>
    </div>
  );
});

export function LanguageManagement() {
  const translateUi = useT();
  const { locale, setLocale, refreshLocalization } = useLocalization();

  const [languages, setLanguages] = useState<Language[]>([]);
  const [selected, setSelected] = useState("");
  const [catalog, setCatalog] = useState<Catalog | null>(null);

  // New Language Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nativeName, setNativeName] = useState("");
  const [direction, setDirection] = useState<"LTR" | "RTL">("LTR");

  // Filter & Search
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [batchSize, setBatchSize] = useState(200);

  // Translation Drafts & Import
  const [drafts, setDrafts] = useState<Record<string, { value: string; source: string; expectedValue: string | null }>>({});
  const draftKey = (language: string, key: string) => language + ":" + key;
  const dirty = Object.entries(drafts).filter(([key]) => key.startsWith(selected + ":"));
  useEffect(() => {
    if (!Object.keys(drafts).length) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const leave = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const next = new URL(anchor.href), current = new URL(window.location.href);
      if (next.pathname === current.pathname && next.search === current.search && next.origin === current.origin) return;
      if (!window.confirm(translateUi("You have unsaved changes. Leave this section and discard them?"))) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", leave, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", leave, true); };
  }, [drafts, translateUi]);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [importFile, setImportFile] = useState<TranslationImport | null>(null);
  const [importValidation, setImportValidation] = useState<TranslationImportValidation | null>(null);
  const [importBatches, setImportBatches] = useState<string[] | null>(null);
  const [readingImportFile, setReadingImportFile] = useState(false);
  const importRequest = useRef(0);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number } | null>(null);
  useEffect(() => {
    importRequest.current++;
    setReadingImportFile(false);
    return () => { importRequest.current++; };
  }, [selected]);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [history, setHistory] = useState<{ entry: Entry; rows: { id: string; previousValue: string | null; newValue: string; createdAt: string }[] } | null>(null);

  // State Feedback
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadLanguages() {
    const rows = await fetch("/api/platform/languages", { cache: "no-store" }).then(
      readData<Language[]>
    );
    setLanguages(rows);
    setSelected((current) => rows.some((item) => item.code === current)
      ? current : rows.find((item) => item.isDefault)?.code ?? rows[0]?.code ?? "");
  }

  useEffect(() => {
    void loadLanguages().catch((cause: unknown) => setError(String(cause)));
  }, []);

  useEffect(() => {
    const nextQuery = search.trim();
    if (nextQuery === query) return;
    const timer = window.setTimeout(() => { setQuery(nextQuery); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, query]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ search: query, missing: missingOnly ? "1" : "0", review: reviewOnly ? "1" : "0",
      page: String(page), pageSize: "40" });
    setCatalogLoading(true);
    fetch(`/api/platform/languages/${encodeURIComponent(selected)}/catalog?${params}`, {
      cache: "no-store", signal: controller.signal,
    }).then(readData<Catalog>).then((result) => {
      if (controller.signal.aborted) return;
      setCatalog(result);
      if (result.page !== page) setPage(result.page);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(requestErrorMessage(cause, String(cause)));
    }).finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [selected, page, query, missingOnly, reviewOnly, reloadVersion]);

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (success) toast.success(translateUi(success));
    } catch (cause) {
      setError(requestErrorMessage(cause, String(cause)));
    } finally {
      setBusy(false);
    }
  }

  async function createLanguage() {
    await run(async () => {
      const created = await fetch("/api/platform/languages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toLowerCase(),
          name: name.trim(),
          nativeName: nativeName.trim(),
          direction,
        }),
      }).then(readData<Language>);
      await refreshAfterSave(loadLanguages);
      setSelected(created.code);
      setReviewOnly(false);
      setCatalog(null);
      setPage(1);
      setSearch("");
      setQuery("");
      setImportFile(null);
      setCode("");
      setName("");
      setNativeName("");
      setIsAddOpen(false);
    }, translateUi("Language added successfully."));
  }

  async function updateLanguage(changes: Partial<Language>) {
    await run(async () => {
      await fetch(`/api/platform/languages/${encodeURIComponent(selected)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(changes),
      }).then(readData<Language>);
      await refreshAfterSave(loadLanguages);
      setReloadVersion((version) => version + 1);
      if (selected === locale && changes.isEnabled === false) {
        const replacement = languages.find((item) => item.isDefault && item.code !== selected)?.code;
        if (replacement) await setLocale(replacement);
      }
      await refreshAfterSave(refreshLocalization);
    }, translateUi("Language settings updated."));
  }

  async function saveEntry(entry: Entry, approveSource = false) {
    const key = draftKey(selected, entry.id), draft = drafts[key];
    const value = approveSource ? entry.translation ?? "" : draft?.value.trim() ?? "";
    if (!value) {
      setError(translateUi("Enter a translation before saving."));
      return;
    }
    setSavingKey(entry.id);
    await run(async () => {
      await fetch(
        `/api/platform/languages/${encodeURIComponent(selected)}/translations/${encodeURIComponent(
          entry.id
        )}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ value, expectedValue: (approveSource ? entry.expectedValue : draft?.expectedValue ?? entry.expectedValue) ?? null,
            ...(approveSource ? { reviewedSource: true } : {}) }),
        }
      ).then(readData<{ changed: boolean }>);
      setDrafts(current => { const next = { ...current }; delete next[key]; return next; });
      setReloadVersion((version) => version + 1);
      try { await refreshLocalization(); } catch { toast.error(translateUi("Translation saved, but the workspace could not refresh. Reload to see the latest text.")); }
    }, translateUi("Translation saved."));
    setSavingKey(null);
  }

  const handleDraftChange = useCallback((id: string, value: string, source: string, expectedValue: string | null) => {
    setDrafts((prev) => {
      const key = draftKey(selected, id);
      const next = { ...prev };
      if (value === (catalog?.entries.find(e => e.id === id)?.translation ?? "")) {
        delete next[key];
      } else {
        next[key] = {
          value,
          source,
          expectedValue: prev[key] ? prev[key].expectedValue : expectedValue,
        };
      }
      return next;
    });
  }, [selected, catalog]);

  const handleResetExpected = useCallback((id: string) => {
    const key = draftKey(selected, id);
    setDrafts((values) => {
      const draft = values[key];
      const entry = catalog?.entries.find(e => e.id === id);
      return draft ? { ...values, [key]: { ...draft, expectedValue: entry?.expectedValue ?? null } } : values;
    });
  }, [selected, catalog]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    const request = ++importRequest.current;
    setImportFile(null);
    setImportValidation(null);
    setImportBatches(null);
    setError(null);
    if (!file) return;
    setReadingImportFile(true);
    try {
      const result = await readTranslationFile(file, selected);
      if (request !== importRequest.current) return;
      if ("error" in result) {
        setError(result.error === "json"
          ? translateUi("This JSON file could not be read. Check its format and download a fresh template if needed.")
          : translateUi("Choose a current template for this language."));
        return;
      }
      setImportValidation(result.validation);
      setImportBatches(result.batches);
      setImportFile(result.value);
    } catch (cause) {
      if (request === importRequest.current) setError(requestErrorMessage(cause, translateUi("Invalid JSON file.")));
    } finally {
      if (request === importRequest.current) setReadingImportFile(false);
    }
  }

  async function importTranslations() {
    if (!importFile || !importBatches?.length) return;
    if (importValidation && importValidation.placeholderErrors.length > 0) {
      setError(translateUi("Please correct placeholder errors before importing."));
      return;
    }
    if (dirty.length) { setError(translateUi("Save or discard your unsaved translations before importing a file.")); return; }
    await run(async () => {
      const path = `/api/platform/languages/${encodeURIComponent(selected)}/${importFile.format === "fourth-piramida-localization-v2" ? "package" : "import"}`;
      let count = 0;
      setImportProgress({ current: 0, total: importBatches.length });
      for (const [index, body] of importBatches.entries()) {
        try {
          setImportProgress({ current: index + 1, total: importBatches.length });
          const result = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body })
            .then(readData<{ imported: number; importedContent?: number }>);
          count += result.imported + (result.importedContent ?? 0);
        } catch (cause) {
          setImportProgress(null);
          setReloadVersion(version => version + 1);
          if (importBatches.length === 1) throw cause;
          throw new Error(translateUi("Batch {batch} of {total} failed. Earlier batches were saved. {error}", {
            batch: index + 1, total: importBatches.length, error: requestErrorMessage(cause, translateUi("Import failed.")),
          }));
        }
      }
      setImportProgress(null);
      setReloadVersion((version) => version + 1);
      setImportFile(null);
      setImportValidation(null);
      try { await refreshLocalization(); } catch { toast.error(translateUi("Translations imported, but the workspace could not refresh. Reload to see the latest text.")); }
      toast.success(new Intl.PluralRules(locale).select(count) === "one"
        ? translateUi("Imported {count} translation.", { count })
        : translateUi("Imported {count} translations.", { count }));
    });
  }
  async function saveAll() {
    if (!dirty.length) return;
    await run(async () => {
      const messages = Object.fromEntries(dirty.map(([key, draft]) => [key.slice(selected.length + 1), { source: draft.source, translation: draft.value, expectedValue: draft.expectedValue }]));
      if (Object.values(messages).some(item => !item.translation.trim())) throw new Error(translateUi("Enter a translation before saving."));
      await fetch(`/api/platform/languages/${encodeURIComponent(selected)}/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ format: "fourth-piramida-ui-v1", locale: selected, messages }) }).then(readData);
      setDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => !messages[key.slice(selected.length + 1)] || !key.startsWith(selected + ":"))));
      setReloadVersion(value => value + 1);
      try { await refreshLocalization(); } catch { toast.error(translateUi("Translation saved, but the workspace could not refresh. Reload to see the latest text.")); }
    }, "Translations saved.");
  }
  async function downloadPackage() {
    await run(async () => {
      const response = await fetch(`/api/platform/languages/${encodeURIComponent(selected)}/package`);
      if (!response.ok) throw new Error("Could not download the translation package.");
      const url = URL.createObjectURL(await response.blob()), anchor = document.createElement("a");
      anchor.href = url; anchor.download = `fourth-piramida-${selected}-complete-translation.json`; anchor.click(); URL.revokeObjectURL(url);
    });
  }
  async function showHistory(entry: Entry) {
    await run(async () => {
      const rows = await fetch(`/api/platform/languages/${encodeURIComponent(selected)}/history?${new URLSearchParams({ key: entry.id })}`).then(readData<{ id: string; previousValue: string | null; newValue: string; createdAt: string }[]>);
      setHistory({ entry, rows });
    });
  }

  const current = languages.find((item) => item.code === selected);
  const currentMeta = resolveLocaleMeta(selected, current?.name ?? selected);

  const entries = catalog?.entries ?? [];
  const ready = catalog?.ready ?? catalog?.translated ?? 0;
  const remaining = catalog ? catalog.total - ready : 0;
  const publishReady = Boolean(catalog && !catalogLoading && catalog.language.code === selected &&
    ready === catalog.total && (current?.isSource || !current?.requireBusinessContent || catalog.businessCoverage.complete));
  const downloadReady = Boolean(catalog && selected && !catalogLoading);
  const pageCount = catalog ? Math.max(1, Math.ceil(catalog.matchingTotal / catalog.pageSize)) : 1;

  const importCount = importFile
    ? Object.values(importFile.messages).filter((item) => item.translation?.trim()).length + Object.values(importFile.products ?? {}).filter(item => item.translation?.name?.trim()).length + Object.values(importFile.categories ?? {}).filter(item => item.translation?.name?.trim()).length
    : 0;
  const fileMessageCount = importFile ? Object.keys(importFile.messages).length + Object.keys(importFile.products ?? {}).length + Object.keys(importFile.categories ?? {}).length : 0;

  const aiPrompt = translateUi(
    "Translate this Fourth Piramida JSON batch into {language} ({code}).\n" +
    "STRICT INSTRUCTIONS:\n" +
    "1. Fill only empty \"translation\" fields. Keep all \"source\", \"id\", \"expectedValue\", format, and locale fields UNCHANGED.\n" +
    "2. CRITICAL: Strictly preserve all {placeholders} (e.g. {count}, {name}, {date}, {amount}, {value0}) exactly as written in the source text. NEVER translate inside curly brackets.\n" +
    "3. Keep the exact count and order of array list items (highlights, inclusions, exclusions).\n" +
    "4. Use clear, modern B2B travel and financial terminology suited for {language}.\n" +
    "5. Return ONLY pure, valid JSON with no markdown wrapping, no conversational explanation, and no truncation.\n" +
    "6. If the batch exceeds your single-response output token limits, ask for a smaller batch rather than returning cut-off JSON.",
    { language: current?.nativeName ?? selected, code: selected }
  );

  async function handleCopyPrompt() {
    try { await navigator.clipboard.writeText(aiPrompt); setCopiedPrompt(true); setTimeout(() => setCopiedPrompt(false), 2000); }
    catch { setError(translateUi("Copy failed. Select the text and copy it manually.")); }
  }

  return (
    <div className="space-y-6">
      {/* Alert Notices */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{translateUi(String(error ?? ""))}</span>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={busy || catalogLoading} onClick={() => void run(async () => { await loadLanguages(); setReloadVersion(version => version + 1); })}><T source="Retry" /></Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setError(null)}
            className="h-6 text-xs"
          >
            <T source="Dismiss" />
          </Button>
        </div>
      )}



      {/* Language Overview Cards Grid */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <Languages className="size-4 text-primary" />
              <span><T source="Platform Languages" /></span>
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              <T source="Manage active languages and real-time translation catalogs." />
            </CardDescription>
          </div>
          <Button permission="languages.edit"
            type="button"
            size="sm"
            onClick={() => setIsAddOpen(true)}
            className="gap-1.5 h-8 text-xs font-semibold"
          >
            <Plus className="size-3.5" />
            <span><T source="Add Language" /></span>
          </Button>
        </CardHeader>

        <CardContent className="space-y-4 pt-1">
          {/* Visual Language Cards */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {languages.map((item) => {
              const isSelected = item.code === selected;
              const meta = resolveLocaleMeta(item.code, item.name);
              return (
                <button
                  key={item.code}
                  data-language-code={item.code}
                  aria-pressed={isSelected}
                  type="button"
                  onClick={() => {
                    setSelected(item.code);
                    setReviewOnly(false);
                    setCatalog(null);
                    setPage(1);
                    setSearch("");
                    setQuery("");
                    setImportFile(null);
                  }}
                  disabled={busy}
                  className={cn(
                    "flex flex-col justify-between rounded-xl border p-3 text-start transition-all cursor-pointer select-none",
                    isSelected
                      ? "border-primary bg-primary/5 shadow-xs ring-1 ring-primary/40"
                      : "border-border/70 bg-card hover:bg-muted/40 hover:border-border"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xl leading-none select-none">{meta.flag}</span>
                      <div className="truncate">
                        <p className="font-bold text-xs text-foreground truncate">
                          {item.nativeName}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {languageDisplayName(item.code, locale, item.name)}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={item.isEnabled ? "default" : "secondary"}
                      className="text-[9px] px-1.5 py-0 font-mono shrink-0"
                    >
                      {item.isDefault ? (
                        <T source="Default" />
                      ) : item.isEnabled ? (
                        <T source="Active" />
                      ) : (
                        <T source="Draft" />
                      )}
                    </Badge>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2 text-[10px] font-mono text-muted-foreground">
                    <span>{item.code.toUpperCase()} · {item.direction}</span>
                    {isSelected && (
                      <span className="font-semibold text-primary flex items-center gap-1">
                        <Check className="size-3" /> <T source="Selected" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Language Controls & Progress */}
          {current && (
            <div className="rounded-xl border border-border/70 bg-muted/30 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl leading-none select-none">{currentMeta.flag}</span>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground">
                        {current.nativeName}
                      </span>
                      <span className="text-xs text-muted-foreground font-mono">
                        ({current.code})
                      </span>
                      <Badge variant="outline" className="text-[10px] font-mono py-0">
                        {current.direction}
                      </Badge>
                      {current.isDefault && (
                        <Badge variant="secondary" className="text-[9px] py-0 font-mono">
                          <T source="Platform Default" />
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {catalog
                        ? translateUi("{done} of {total} messages ready ({percent}%)", {
                            done: ready,
                            total: catalog.total,
                            percent: catalog.completenessPercent,
                          })
                        : translateUi("Loading catalog...")}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || current.isDefault || !publishReady}
                    onClick={() => void updateLanguage({ isDefault: true })}
                    className="h-8 text-xs font-semibold cursor-pointer"
                  >
                    <T source="Set Default" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || (current.isDefault && current.isEnabled) || (!current.isEnabled && !publishReady)}
                    onClick={() => void updateLanguage({ isEnabled: !current.isEnabled })}
                    className="h-8 text-xs font-semibold cursor-pointer"
                  >
                    {current.isEnabled ? <T source="Disable" /> : <T source="Enable" />}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void updateLanguage({
                        direction: current.direction === "RTL" ? "LTR" : "RTL",
                      })
                    }
                    className="h-8 text-xs font-mono font-semibold cursor-pointer"
                  >
                    {current.direction === "RTL" ? <T source={"Switch to LTR"} /> : <T source={"Switch to RTL"} />}
                  </Button>
                </div>
              </div>

              {!publishReady && catalog && (
                <div role="status" className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span><T source="Complete all interface translations before enabling this language or making it the default." /></span>
                </div>
              )}

              {/* 4 Clean Metric Cards */}
              {catalog && !current.isSource && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-0.5">
                  <div className="rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
                    <div className="flex items-center justify-between text-muted-foreground mb-1">
                      <span className="text-[11px] font-medium"><T source="Ready Coverage" /></span>
                      <span className="text-[10px] font-mono font-bold text-primary">{catalog.completenessPercent}%</span>
                    </div>
                    <p className="text-base sm:text-lg font-bold text-foreground tabular-nums">
                      {ready.toLocaleString()} / {catalog.total.toLocaleString()}
                    </p>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted mt-2">
                      <div className="h-full bg-primary transition-all duration-300" style={{ width: `${catalog.completenessPercent}%` }} />
                    </div>
                  </div>

                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 shadow-2xs">
                    <div className="flex items-center justify-between text-foreground mb-1">
                      <span className="text-[11px] font-medium"><T source="Needs Translation" /></span>
                      <Badge variant="secondary" className="text-[9px] px-1 py-0 font-mono">
                        <T source="Pending" />
                      </Badge>
                    </div>
                    <p className="text-base sm:text-lg font-bold text-foreground tabular-nums">
                      {(catalog.fallback ?? remaining).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-1 truncate">
                      <T source="Using English fallback" />
                    </p>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
                    <div className="flex items-center justify-between text-muted-foreground mb-1">
                      <span className="text-[11px] font-medium"><T source="System Built-In" /></span>
                      <Badge variant="secondary" className="text-[9px] px-1 py-0 font-mono">
                        <T source="Defaults" />
                      </Badge>
                    </div>
                    <p className="text-base sm:text-lg font-bold text-foreground tabular-nums">
                      {(catalog.builtIn ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-1 truncate">
                      <T source="Standard platform terms" />
                    </p>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
                    <div className="flex items-center justify-between text-muted-foreground mb-1">
                      <span className="text-[11px] font-medium"><T source="Custom Saved" /></span>
                      <Badge variant="secondary" className="text-[9px] px-1 py-0 font-mono">
                        <T source="Saved" />
                      </Badge>
                    </div>
                    <p className="text-base sm:text-lg font-bold text-foreground tabular-nums">
                      {(catalog.translated ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-1 truncate">
                      {catalog.reviewRequired ? translateUi("{count} need review", { count: catalog.reviewRequired }) : translateUi("Admin overrides")}
                    </p>
                  </div>
                </div>
              )}

              {/* Progress Bar (Overall) */}
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${catalog?.completenessPercent ?? 0}%` }}
                />
              </div>

              {/* Meta details footer */}
              <div className="flex flex-col gap-2 pt-1 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={current.requireBusinessContent}
                      disabled={busy}
                      onChange={(e) =>
                        void updateLanguage({ requireBusinessContent: e.target.checked })
                      }
                      className="rounded border-border text-primary focus:ring-primary/40 size-3.5"
                    />
                    <span className="font-medium text-foreground"><T source="Require translated catalog to publish products in this language" /></span>
                  </label>
                  <p className="text-[11px] text-muted-foreground ps-5.5 leading-relaxed max-w-2xl">
                    <T source="When enabled, tours in the Tour Catalog cannot be published unless their commercial titles, descriptions, and categories are translated into this language. When disabled, untranslated tours fall back to the source language." />
                  </p>
                </div>

                <div className="flex items-center gap-3 text-[11px]">
                  {Boolean(catalog?.scriptOnly) && (
                    <span className="flex items-center gap-1" title={translateUi("CLI maintenance strings from apps/api/src/scripts/ are excluded from interface requirements")}>
                      <Info className="size-3 text-muted-foreground" />
                      <T source="{count} maintenance scripts excluded" values={{ count: catalog?.scriptOnly ?? 0 }} />
                    </span>
                  )}
                  {catalog && current.requireBusinessContent && !current.isSource && (catalog.businessCoverage.missingProducts > 0 || catalog.businessCoverage.missingCategories > 0) && (
                    <span className="text-foreground font-medium">
                      <T source="Tours needing translation: {count}" values={{ count: catalog.businessCoverage.missingProducts + catalog.businessCoverage.missingCategories }} />
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* AI Batch Translation Studio */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-3 border-b border-border/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                <Sparkles className="size-4 text-amber-500" />
                <span><T source="AI Batch Translation Studio" /></span>
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                <T source="Translate interface messages in manageable chunks using ChatGPT, Claude, or Gemini. Preserves tokens and prevents truncation." />
              </CardDescription>
            </div>
            {catalog && (
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="font-semibold text-xs border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200">
                  <T source="{remaining} messages pending" values={{ remaining }} />
                </Badge>
                {remaining > 0 && (
                  <span className="text-xs text-muted-foreground font-mono">
                    (~{Math.ceil(remaining / batchSize)} {translateUi("batches of {size}", { size: batchSize })})
                  </span>
                )}
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {/* 3-Step Guided Workflow Grid */}
          <div className="grid gap-3 sm:grid-cols-3">
            {/* Step 1: Export Chunk */}
            <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-card p-3.5 space-y-3 shadow-2xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center justify-center size-5 rounded-full bg-primary/10 text-[11px] font-bold text-primary font-mono">1</span>
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider"><T source="Step 1: Export" /></span>
                </div>
                <h4 className="text-xs font-bold text-foreground"><T source="Download Batch JSON" /></h4>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  <T source="Download the next chunk of missing messages. Sized to fit AI response limits." />
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] text-muted-foreground font-medium"><T source="Batch Size:" /></span>
                  <Select
                    aria-label={translateUi("Batch size")}
                    className="h-7 w-28 rounded-lg border border-border/80 bg-background px-2 text-xs font-semibold text-foreground cursor-pointer"
                    value={batchSize}
                    onChange={(e) => setBatchSize(Number(e.target.value))}
                  >
                    <option value={50}><T source={"50 strings"} /></option>
                    <option value={100}><T source={"100 strings"} /></option>
                    <option value={200}><T source={"200 strings (Rec.)"} /></option>
                    <option value={250}><T source={"250 strings"} /></option>
                    <option value={500}><T source={"500 strings"} /></option>
                  </Select>
                </div>

                <a
                  className={cn(
                    "inline-flex h-8.5 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground transition-all shadow-xs cursor-pointer hover:bg-primary/90",
                    (!downloadReady || remaining === 0) && "pointer-events-none opacity-50"
                  )}
                  href={downloadReady && remaining > 0 ? `/api/platform/languages/${encodeURIComponent(selected)}/template?missing=1&limit=${batchSize}` : undefined}
                  download
                  aria-disabled={!downloadReady || remaining === 0}
                  tabIndex={downloadReady && remaining > 0 ? 0 : -1}
                >
                  <Download className="size-3.5" />
                  <span>
                    {remaining === 0
                      ? translateUi("All strings translated!")
                      : translateUi("Download Next {count}", { count: Math.min(batchSize, remaining) })}
                  </span>
                </a>
              </div>
            </div>

            {/* Step 2: AI Prompt */}
            <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-card p-3.5 space-y-3 shadow-2xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center justify-center size-5 rounded-full bg-primary/10 text-[11px] font-bold text-primary font-mono">2</span>
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider"><T source="Step 2: Translate" /></span>
                </div>
                <h4 className="text-xs font-bold text-foreground"><T source="Translate with AI" /></h4>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  <T source="Copy instructions with placeholder safety rules and paste into ChatGPT or Claude with the JSON." />
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyPrompt}
                  className="h-8.5 w-full text-xs gap-1.5 rounded-xl border-border/80 font-bold cursor-pointer hover:bg-muted"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="size-3.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400"><T source="Prompt Copied!" /></span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5 text-muted-foreground" />
                      <span><T source="Copy AI Prompt" /></span>
                    </>
                  )}
                </Button>
                <p className="text-[10px] text-muted-foreground text-center">
                  <T source="Enforces {placeholders} preservation and pure JSON output" />
                </p>
              </div>
            </div>

            {/* Step 3: Upload & Import */}
            <div className="flex flex-col justify-between rounded-xl border border-border/80 bg-card p-3.5 space-y-3 shadow-2xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center justify-center size-5 rounded-full bg-primary/10 text-[11px] font-bold text-primary font-mono">3</span>
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider"><T source="Step 3: Import" /></span>
                </div>
                <h4 className="text-xs font-bold text-foreground"><T source="Upload & Validate" /></h4>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  <T source="Upload the translated JSON. Placeholders and syntax are pre-validated before import." />
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <label
                  className={cn(
                    "inline-flex h-8.5 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border/80 bg-card px-3 text-xs font-bold text-foreground transition-all shadow-xs hover:bg-muted",
                    !downloadReady && "pointer-events-none opacity-50"
                  )}
                >
                  <Upload className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span><T source="Choose JSON File" /></span>
                  <input
                    className="sr-only"
                    type="file"
                    accept="application/json,.json"
                    disabled={!downloadReady}
                    onChange={(e) => void chooseFile(e)}
                  />
                </label>
                {readingImportFile ? (
                  <p className="text-[10px] text-muted-foreground text-center" role="status"><T source="Loading..." /></p>
                ) : importFile ? (
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold text-center truncate">
                    {translateUi("File selected: {count} messages", { count: fileMessageCount })}
                  </p>
                ) : (
                  <p className="text-[10px] text-muted-foreground text-center">
                    <T source="Accepts UI batch or package JSON" />
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Real-time Import Progress Bar */}
          {importProgress && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-primary flex items-center gap-1.5">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  <T source="Importing batch {current} of {total}..." values={{ current: importProgress.current, total: importProgress.total }} />
                </span>
                <span className="font-mono font-bold text-primary">
                  {Math.round((importProgress.current / importProgress.total) * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-primary/20">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${(importProgress.current / importProgress.total) * 100}%` }}
                />
              </div>
            </div>
          )}

          {/* Client-side Pre-Flight Validation Results */}
          {importFile && importValidation && (
            <div className="space-y-2">
              {importValidation.placeholderErrors.length > 0 ? (
                <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive space-y-2 shadow-2xs">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>
                      <T source="Placeholder Mismatch Detected ({count} errors)" values={{ count: importValidation.placeholderErrors.length }} />
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    <T source="The AI translated or modified placeholders inside curly brackets. Placeholders like {count} or {name} must remain identical to English." />
                  </p>
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto text-[10px] font-mono bg-destructive/15 rounded-lg p-2.5 border border-destructive/20">
                    {importValidation.placeholderErrors.slice(0, 5).map((err) => (
                      <li key={err.key} className="space-y-0.5">
                        <span className="font-bold">{err.key}</span><T source={": expected"} />{" "}<code className="bg-destructive/20 px-1 py-0.5 rounded font-bold">{err.expected.join(", ") || "none"}</code><T source={", found"} />{" "}<code className="bg-destructive/20 px-1 py-0.5 rounded font-bold">{err.actual.join(", ") || "none"}</code>
                      </li>
                    ))}
                    {importValidation.placeholderErrors.length > 5 && (
                      <li className="text-muted-foreground italic pt-1">
                        {translateUi("...and {count} more errors", { count: importValidation.placeholderErrors.length - 5 })}
                      </li>
                    )}
                  </ul>
                  <p className="text-[11px] font-semibold text-destructive">
                    <T source="Please fix these placeholder keys in your JSON and re-upload before importing." />
                  </p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-950 dark:text-emerald-200 shadow-2xs">
                  <div className="space-y-0.5">
                    <p className="font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                      <Check className="size-4 shrink-0" />
                      <T source="Pre-flight validation passed! 0 errors." />
                    </p>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-400">
                      <T source="{valid} valid translations ({newCount} new, {changed} updated). All placeholders verified." values={{
                        valid: importValidation.validCount,
                        newCount: importValidation.newCount,
                        changed: importValidation.changedCount,
                      }} />
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || (importValidation && importValidation.placeholderErrors.length > 0) || importCount === 0 || !importBatches?.length}
                    onClick={() => void importTranslations()}
                    className="h-8.5 px-4 text-xs font-bold gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-xs shrink-0"
                  >
                    {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                    <span><T source="Import JSON" /></span>
                  </Button>
                </div>
              )}
            </div>
          )}

          {importFile && (
            <details className="rounded-xl border border-border/70 bg-card p-3 text-xs">
              <summary className="cursor-pointer font-bold text-foreground">
                <T source="Review import preview" />
              </summary>
              <p className="my-2 text-muted-foreground">
                <T source="Nonempty translations replace saved values when the file's expected values still match. Conflicts roll back the affected batch. Empty message values are skipped." />
              </p>
              {importFile.format === "fourth-piramida-localization-v2" && <p className="my-2 text-muted-foreground">
                <T source="Importing updates translated tour content. Translation updates are visible immediately in enabled languages." />
              </p>}
              <ul className="space-y-2">
                {Object.entries(importFile.messages)
                  .filter(([, item]) => item.translation.trim() && item.translation !== item.expectedValue)
                  .slice(0, 6)
                  .map(([key, item]) => (
                    <li key={key} className="rounded-lg bg-muted/60 p-2 border border-border/40">
                      <span data-localization-source className="font-semibold block text-foreground">{item.source}</span>
                      <p dir={current?.direction.toLowerCase()} className="text-muted-foreground mt-0.5">{item.translation}</p>
                    </li>
                  ))}
                {Object.entries({ ...importFile.products, ...importFile.categories })
                  .filter(([, item]) => item.translation.name.trim())
                  .slice(0, 6)
                  .map(([key, item]) => (
                    <li key={key} className="rounded-lg bg-muted/60 p-2 border border-border/40">
                      <span data-localization-source className="font-semibold block text-foreground">
                        {item.source?.name ?? translateUi("Tour and category content")}
                      </span>
                      <p dir={current?.direction.toLowerCase()} className="text-muted-foreground mt-0.5">{item.translation.name}</p>
                    </li>
                  ))}
              </ul>
            </details>
          )}

          {/* Advanced / Developer Archive Exports (Collapsible) */}
          <details className="group rounded-xl border border-border/60 bg-muted/20 p-3 text-xs transition-all">
            <summary className="cursor-pointer font-bold text-foreground flex items-center justify-between select-none">
              <span className="flex items-center gap-1.5 text-muted-foreground group-hover:text-foreground">
                <Download className="size-3.5" />
                <T source="Full Catalog & Archive Exports (Offline backups & developer use)" />
              </span>
              <ChevronLeft className="size-3.5 text-muted-foreground transition-transform duration-200 group-open:-rotate-90 rtl:group-open:rotate-90" />
            </summary>
            <div className="mt-2.5 pt-2 border-t border-border/40 space-y-2 text-muted-foreground">
              <p className="text-[11px] leading-relaxed">
                <T source="⚠️ Note: Full catalog and large missing exports contain thousands of strings and exceed single AI chat output limits. Use the batch workflow above for AI translation." />
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-all shadow-2xs cursor-pointer",
                    downloadReady ? "hover:bg-muted/70 hover:border-border" : "pointer-events-none opacity-50"
                  )}
                  href={downloadReady ? `/api/platform/languages/${encodeURIComponent(selected)}/template?missing=0&all=1` : undefined}
                  download
                  aria-disabled={!downloadReady}
                  tabIndex={downloadReady ? 0 : -1}
                >
                  <Download className="size-3.5 text-muted-foreground" />
                  <span><T source="Full catalog ({count})" values={{ count: catalog?.total ?? 0 }} /></span>
                </a>

                <a
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-all shadow-2xs cursor-pointer",
                    downloadReady && remaining > 0 ? "hover:bg-muted/70 hover:border-border" : "pointer-events-none opacity-50"
                  )}
                  href={downloadReady && remaining > 0 ? `/api/platform/languages/${encodeURIComponent(selected)}/template?missing=1&all=1` : undefined}
                  download
                  aria-disabled={!downloadReady || remaining === 0}
                  tabIndex={downloadReady && remaining > 0 ? 0 : -1}
                >
                  <Download className="size-3.5 text-muted-foreground" />
                  <span><T source="Download all {count} missing" values={{ count: remaining }} /></span>
                </a>

                <Button permission="languages.export"
                  variant="outline"
                  size="sm"
                  disabled={busy || !selected || current?.isSource}
                  onClick={() => void downloadPackage()}
                  className="h-8 text-xs gap-1.5 rounded-lg border-border/80 font-semibold cursor-pointer"
                >
                  <Download className="size-3.5 text-muted-foreground" />
                  <T source="Complete translation package" />
                </Button>
              </div>
            </div>
          </details>

          {/* Clean Collapsible Workflow Guide (De-noised!) */}
          <details className="group rounded-xl border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground transition-all">
            <summary className="cursor-pointer font-bold text-foreground flex items-center justify-between select-none">
              <span className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-[#d4af37]" />
                <T source="Batch workflow guide & instructions" />
              </span>
              <ChevronLeft className="size-3.5 text-muted-foreground transition-transform duration-200 group-open:-rotate-90 rtl:group-open:rotate-90" />
            </summary>
            <div className="mt-2.5 space-y-2 pt-2 border-t border-border/40 leading-relaxed">
              <p>
                <T source="Batch size is the maximum number of untranslated messages in the next JSON file. Import that file, then download the next batch until the remaining count reaches zero. Smaller batches fit AI output limits more reliably." />
              </p>
              <p>
                <T source="UI batches contain interface messages. The complete package also includes tour descriptions, pickup instructions, cancellation wording, highlights and category names. Fill translation fields only; keep source text, IDs and expected values unchanged." />
              </p>
              <p>
                <T source="Tour content changes require a Draft or Unpublished tour. Unpublish a live tour before changing its translations, then republish it. Unchanged content is skipped." />
              </p>
              {catalog && (
                <ol className="grid gap-2 text-xs sm:grid-cols-3 pt-1" aria-label={translateUi("Language publishing checklist")}>
                  <li className="rounded-xl border border-border/70 bg-card p-2.5">
                    <span className="font-bold text-foreground block mb-0.5"><T source="1. Interface and errors" /></span>
                    <p className="font-mono text-muted-foreground">{catalog.translated}/{catalog.total}</p>
                  </li>
                  <li className="rounded-xl border border-border/70 bg-card p-2.5">
                    <span className="font-bold text-foreground block mb-0.5"><T source="2. Tour and category content" /></span>
                    <p className="text-muted-foreground">{translateUi("{count} content records still need translation", { count: catalog.businessCoverage.missingProducts + catalog.businessCoverage.missingCategories })}</p>
                  </li>
                  <li className="rounded-xl border border-border/70 bg-card p-2.5">
                    <span className="font-bold text-foreground block mb-0.5"><T source="3. Review and publish" /></span>
                    <p className="text-muted-foreground"><T source="Review wording, forms, popups and RTL layout before enabling the language." /></p>
                  </li>
                </ol>
              )}
            </div>
          </details>
        </CardContent>
      </Card>

      {/* Interface Messages Editor */}
      {Object.keys(drafts).length > 0 && (
        <div data-unsaved="true" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 shadow-xs" role="status">
          <span className="text-xs font-semibold text-amber-950 dark:text-amber-200">
            {translateUi("{count} unsaved translations in this language", { count: dirty.length })}
          </span>
          <div className="flex items-center gap-2">
            <Button permission="languages.edit" size="sm" disabled={busy || !dirty.length} onClick={() => void saveAll()} className="h-8 text-xs font-bold cursor-pointer">
              <T source="Save changes" />
            </Button>
            <Button variant="outline" size="sm" disabled={busy || !dirty.length} onClick={() => setDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(selected + ":"))))} className="h-8 text-xs font-semibold cursor-pointer">
              <T source="Discard changes" />
            </Button>
          </div>
        </div>
      )}

      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-bold text-foreground">
                <T source="Message Catalog" />
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                <T source="Search and edit individual UI strings for the selected language." />
              </CardDescription>
            </div>

            {/* Search & Missing Filter */}
            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 sm:w-64">
                <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                <SearchInput
                  className="h-8 ps-8 text-xs rounded-xl"
                  value={search}
                  onValueChange={setSearch}
                  placeholder={translateUi("Search strings...")}
                />
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={missingOnly}
                  onChange={(e) => { setMissingOnly(e.target.checked); setPage(1); }}
                  className="rounded border-border text-primary focus:ring-primary/40 size-3.5"
                />
                <span className="font-medium text-foreground"><T source="Missing Only" /></span>
              </label>
              {(reviewOnly || Boolean(catalog?.reviewRequired)) && <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground shrink-0 cursor-pointer">
                <input type="checkbox" checked={reviewOnly} onChange={event => { setReviewOnly(event.target.checked); setPage(1); }} />
                <T source="Awaiting source review" />
              </label>}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-1">
          <div aria-busy={catalogLoading} className={cn("max-h-[34rem] space-y-2.5 overflow-y-auto rounded-xl border border-border/70 p-2.5",
            catalogLoading && catalog && "opacity-60")}>
            {catalogLoading && !catalog ? (
              <div className="py-12 text-center text-xs text-muted-foreground"><T source="Loading messages..." /></div>
            ) : entries.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                <T source="No messages match your current search or filter." />
              </div>
            ) : (
              entries.map((entry) => (
                <MessageRow
                  key={entry.id}
                  entry={entry}
                  currentDirection={current?.direction}
                  currentNativeName={current?.nativeName ?? selected}
                  draft={drafts[draftKey(selected, entry.id)]}
                  isSaving={savingKey === entry.id}
                  busy={busy}
                  catalogLoading={catalogLoading}
                  translateUi={translateUi}
                  onDraftChange={handleDraftChange}
                  onSave={(e) => void saveEntry(e)}
                  onApproveSource={(e) => void saveEntry(e, true)}
                  onShowHistory={(e) => void showHistory(e)}
                  onResetExpected={handleResetExpected}
                />
              ))
            )}
          </div>
          {catalog && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span><T source="Showing {start}–{end} of {count} matching messages" values={{
                start: catalog.matchingTotal ? (catalog.page - 1) * catalog.pageSize + 1 : 0,
                end: Math.min(catalog.page * catalog.pageSize, catalog.matchingTotal),
                count: catalog.matchingTotal,
              }} /></span>
              <div className="flex items-center gap-2">
                {catalogLoading && <LoaderCircle className="size-3.5 animate-spin" />}
                <Button type="button" size="sm" variant="outline" disabled={catalogLoading || page <= 1}
                  onClick={() => { smoothScrollToTop(); setPage((value) => value - 1); }}
                  className="h-8.5 min-w-20 gap-1.5 rounded-xl border-border/80 bg-background/80 text-xs font-semibold shadow-2xs hover:bg-muted disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                ><ChevronLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" /><T source="Previous" /></Button>
                <span className="flex h-8.5 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 px-3 text-xs font-bold text-primary dark:bg-primary/20 dark:text-primary-foreground select-none tabular-nums shadow-2xs"><T source="Page {page} of {total}" values={{ page: catalog.page, total: pageCount }} /></span>
                <Button type="button" size="sm" variant="outline" disabled={catalogLoading || page >= pageCount}
                  onClick={() => { smoothScrollToTop(); setPage((value) => value + 1); }}
                  className="h-8.5 min-w-20 gap-1.5 rounded-xl border-border/80 bg-background/80 text-xs font-semibold shadow-2xs hover:bg-muted disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                ><T source="Next" /><ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" /></Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>


      {/* Modal: Add Language */}
      <DialogRoot open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Languages className="size-4 text-primary" />
              <span><T source="Add Platform Language" /></span>
            </DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-foreground"><T source="Language Code" /></label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={maxLanguageCodeLength}
                placeholder={translateUi("e.g. fr or es")}
                className="h-9 text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                <T source="Use a language tag such as fr, pt-BR, or zh-Hant-TW." />
              </p>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-foreground"><T source="Language name" /></label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={translateUi("e.g. French")}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-foreground"><T source="Native Name" /></label>
              <Input
                value={nativeName}
                onChange={(e) => setNativeName(e.target.value)}
                placeholder={translateUi("e.g. Français")}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-foreground"><T source="Text Direction" /></label>
              <Select
                className="h-9 w-full rounded-lg border border-border/80 bg-background px-3 text-xs"
                value={direction}
                onChange={(e) => setDirection(e.target.value as "LTR" | "RTL")}
              >
                <option value="LTR"><T source="LTR (left to right)" /></option>
                <option value="RTL"><T source="RTL (right to left)" /></option>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="sm" className="text-xs">
                <T source="Cancel" />
              </Button>
            </DialogClose>
            <Button permission="languages.edit"
              size="sm"
              disabled={busy || !isLanguageCode(code.trim()) || !name.trim() || !nativeName.trim()}
              onClick={() => void createLanguage()}
              className="text-xs gap-1.5"
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              <span><T source="Create Language" /></span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
      <DialogRoot open={Boolean(history)} onOpenChange={open => { if (!open) setHistory(null); }}><DialogContent><DialogHeader><DialogTitle><T source="Translation history" /></DialogTitle></DialogHeader><DialogBody className="space-y-3">
        <p data-localization-source>{history?.entry.source}</p><p className="text-sm text-muted-foreground"><T source="Latest 20 saved revisions. Choosing a previous value adds an unsaved draft; saving it creates a new revision." /></p>
        {history?.rows.length === 0 && <p><T source="No translation history yet." /></p>}
        {history?.rows.map(row => <div key={row.id} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{uiDateTimeFormat(locale === "und" ? "en" : locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(row.createdAt))}</p><p dir={current?.direction.toLowerCase()} className="my-2 whitespace-pre-wrap">{row.newValue}</p><Button size="sm" variant="outline" onClick={() => { if (!history) return; const key = draftKey(selected, history.entry.id); setDrafts(values => ({ ...values, [key]: { value: row.newValue, source: history.entry.source, expectedValue: history.entry.expectedValue ?? null } })); setHistory(null); }}><T source="Use this value as draft" /></Button></div>)}
      </DialogBody><DialogFooter><Button variant="outline" onClick={() => setHistory(null)}><T source="Close" /></Button></DialogFooter></DialogContent></DialogRoot>
    </div>
  );
}
