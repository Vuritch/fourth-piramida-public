"use client";
import { completeSavedCallback, refreshAfterSave } from "@/lib/saved-refresh";

import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch, fetchApiPageResponse as fetchPage } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { localizedCode } from "@/components/localized-code";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { T, useT } from "@/components/localization-provider";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/components/confirmation-provider";
import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";
import { cn } from "@/lib/utils";
import { bindCatalogForm, submitCatalogForm, type CatalogEditorElement } from "@/lib/catalog-editor-form";
import {
  Plus,
  Trash2,
  History,
  Building2,
  AlertCircle,
  Layers,
  Pencil,
  X,
  Sparkles,
} from "lucide-react";

type Product = Readonly<{ id: string; code: string; name: string; status: string }>;
type Partner = Readonly<{ id: string; legalName: string; displayName: string | null; status: string }>;
type Choice = Readonly<{
  localizedLabel?: string;
  id: string;
  code: string;
  label: string;
  isIncluded: boolean;
  isActive: boolean;
  prices: readonly Readonly<{
    unit: string;
    baseAmount: string;
    partnerAmount: string | null;
    effectiveAmount: string;
  }>[];
}>;
type Group = Readonly<{
  localizedLabel?: string;
  id: string;
  code: string;
  label: string;
  isRequired: boolean;
  selectionMode: "SINGLE" | "MULTI";
  isActive: boolean;
  choices: readonly Choice[];
}>;
type HistoryType = Readonly<{
  basePrices: readonly Readonly<{
    id: string;
    unit: string;
    amount: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>[];
  partnerPrices: readonly Readonly<{
    id: string;
    unit: string;
    amount: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>[];
}>;

const units = ["ADULT", "CHILD", "INFANT", "PERSON", "VEHICLE", "BOOKING", "FLAT"];
const selectClass = "h-9 w-full rounded-lg border border-input bg-background px-3 text-xs";
const readData = readApiData;

function slugifyCode(text: string): string {
  const code = text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return code && (!/^[A-Z]/.test(code) || code.length < 2) ? ("OPTION_" + code).slice(0, 50) : code;
}

const PRESET_TEMPLATES = [
  {
    title: "Meal preference",
    code: "MEAL_PREFERENCE",
    icon: "🥗",
    selectionMode: "SINGLE" as const,
    isRequired: true,
    description: "Standard, Vegetarian, Vegan, Halal",
    choices: [
      { label: "Standard Meal", code: "STANDARD" },
      { label: "Vegetarian", code: "VEGETARIAN" },
      { label: "Vegan", code: "VEGAN" },
      { label: "Halal", code: "HALAL" },
    ],
  },
  {
    title: "Equipment size",
    code: "EQUIPMENT_SIZE",
    icon: "🤿",
    selectionMode: "SINGLE" as const,
    isRequired: false,
    description: "Small (S), Medium (M), Large (L), Extra Large (XL)",
    choices: [
      { label: "Small (S)", code: "SIZE_S" },
      { label: "Medium (M)", code: "SIZE_M" },
      { label: "Large (L)", code: "SIZE_L" },
      { label: "Extra Large (XL)", code: "SIZE_XL" },
    ],
  },
  {
    title: "Pickup location",
    code: "PICKUP_LOCATION",
    icon: "📍",
    selectionMode: "SINGLE" as const,
    isRequired: true,
    description: "City Center, North Coast Hotels, South Bay Resort",
    choices: [
      { label: "City Center", code: "CITY_CENTER" },
      { label: "North Coast Hotels", code: "NORTH_COAST" },
      { label: "South Bay Resort", code: "SOUTH_BAY" },
    ],
  },
] as const;

export function ProductOptionsManagement({
  initialProductId,
  hideProductSelect = false,
  onDirtyChange,
  onBusyChange,
  onSaved,
}: Readonly<{ initialProductId?: string; hideProductSelect?: boolean; onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void; onSaved?: () => void }> = {}) {
  const translateUi = useT();
  const confirm = useConfirm();
  const editorRef = useRef<HTMLDivElement>(null);
  const dirtyChange = useRef(onDirtyChange);
  dirtyChange.current = onDirtyChange;
  function syncDirty() { dirtyChange.current?.(Boolean(editorRef.current?.querySelector("form[data-editor-dirty=true]"))); }
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [partners, setPartners] = useState<readonly Partner[]>([]);
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [partnerId, setPartnerId] = useState("");
  const [groups, setGroups] = useState<readonly Group[]>([]);
  const [loadedProductId, setLoadedProductId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Readonly<{ choiceId: string; data: HistoryType }> | null>(null);

  // Modern UI states
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [addingChoiceGroupId, setAddingChoiceGroupId] = useState<string | null>(null);
  const [editingChoiceId, setEditingChoiceId] = useState<string | null>(null);

  // Group creation form state
  const [newGroupLabel, setNewGroupLabel] = useState("");
  const [newGroupCode, setNewGroupCode] = useState("");
  const [newGroupCodeTouched, setNewGroupCodeTouched] = useState(false);
  const [newGroupSelectionMode, setNewGroupSelectionMode] = useState<"SINGLE" | "MULTI">("SINGLE");
  const [newGroupIsRequired, setNewGroupIsRequired] = useState(false);

  // Choice creation form state
  const [newChoiceLabel, setNewChoiceLabel] = useState("");
  const [newChoiceCode, setNewChoiceCode] = useState("");
  const [newChoiceCodeTouched, setNewChoiceCodeTouched] = useState(false);
  const [newChoiceIsIncluded, setNewChoiceIsIncluded] = useState(true);

  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(syncDirty, [showAddGroup, editingGroupId, addingChoiceGroupId, editingChoiceId]);
  useEffect(() => {
    let active = true;
    Promise.all([
      fetchPage(
        `/api/platform/catalog/products/lookup${
          initialProductId ? `?productId=${encodeURIComponent(initialProductId)}` : ""
        }`,
        { cache: "no-store" }
      ).then(readData<readonly Product[]>),
      fetchPage("/api/platform/catalog/pricing/partners", { cache: "no-store" }).then(
        readData<readonly Partner[]>
      ),
    ])
      .then(([loadedProducts, loadedPartners]) => {
        if (!active) return;
        setProducts(loadedProducts);
        setPartners(
          loadedPartners.filter(
            (partner) => partner.status !== "REJECTED" && partner.status !== "ARCHIVED"
          )
        );
        setProductId((current) => initialProductId || current || loadedProducts[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load options context."));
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
    setLoadedProductId("");
    setHistory(null);
    const query = partnerId ? `?partnerCompanyId=${encodeURIComponent(partnerId)}` : "";
    fetchPage(
      `/api/platform/catalog/products/${encodeURIComponent(productId)}/options${query}`,
      { cache: "no-store" }
    )
      .then(readData<readonly Group[]>)
      .then((rows) => {
        if (!active) return;
        setGroups(rows.filter((group) => group.code !== "PAID_EXTRA_SERVICES"));
        setLoadedProductId(productId);
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load options."));
      });
    return () => {
      active = false;
    };
  }, [productId, partnerId]);

  const product = products.find((item) => item.id === productId);
  const structureEditable = loadedProductId === productId;
  const priceEditable = loadedProductId === productId;

  async function reload() {
    const query = partnerId ? `?partnerCompanyId=${encodeURIComponent(partnerId)}` : "";
    setLoadedProductId("");
    const rows = await fetch(
      `/api/platform/catalog/products/${encodeURIComponent(productId)}/options${query}`,
      { cache: "no-store" }
    ).then(readData<readonly Group[]>);
    setGroups(rows.filter((group) => group.code !== "PAID_EXTRA_SERVICES"));
    setHistory(null);
    setLoadedProductId(productId); setError(null);
  }

  async function mutate(path: string, method: "POST" | "PATCH", body: unknown, message: string) {
    setBusy(true);
    setError(null);
    try {
      await readData(
        await fetch(path, {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      );
      await refreshAfterSave(reload);
      await completeSavedCallback(() => onSaved?.());
      toast.success(translateUi(message));
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to update options.");
      toast.error(translateUi(msg));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function basePath() {
    return `/api/platform/catalog/products/${encodeURIComponent(productId)}/options`;
  }

  async function deleteGroup(group: Group) {
    if (!structureEditable || busy) return;
    const confirmed = await confirm({
      title: translateUi("Delete option group"),
      message: translateUi(
        "Are you sure you want to delete the option group \"{label}\"? All its choices and pricing overrides will be permanently removed.",
        { label: group.label }
      ),
      confirmLabel: translateUi("Delete group"),
      destructive: true,
    });
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${basePath()}/${encodeURIComponent(group.id)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(`Unable to delete option group (${response.status}).`);
      }
      await refreshAfterSave(reload);
      toast.success(translateUi("Option group deleted."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to delete option group.");
      toast.error(translateUi(msg));
    } finally {
      setBusy(false);
    }
  }

  async function deleteChoice(choice: Choice) {
    if (!structureEditable || busy) return;
    const confirmed = await confirm({
      title: translateUi("Delete choice"),
      message: translateUi(
        "Are you sure you want to delete choice \"{label}\"? Its pricing and overrides will be removed.",
        { label: choice.label }
      ),
      confirmLabel: translateUi("Delete choice"),
      destructive: true,
    });
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `${basePath()}/choices/${encodeURIComponent(choice.id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        throw new Error(`Unable to delete choice (${response.status}).`);
      }
      await refreshAfterSave(reload);
      toast.success(translateUi("Choice deleted."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to delete choice.");
      toast.error(translateUi(msg));
    } finally {
      setBusy(false);
    }
  }

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!structureEditable) return false;
    const finalCode = (newGroupCode || slugifyCode(newGroupLabel) || "GROUP_" + crypto.randomUUID().slice(0, 8)).trim().toUpperCase();
    const finalLabel = newGroupLabel.trim();
    if (!finalCode || !finalLabel) return false;
    const saved = await mutate(
      basePath(),
      "POST",
      {
        code: finalCode,
        label: finalLabel,
        isRequired: newGroupIsRequired,
        selectionMode: newGroupSelectionMode,
      },
      "Option group created."
    );
    if (!saved) return false;
    setNewGroupLabel("");
    setNewGroupCode("");
    setNewGroupCodeTouched(false);
    setNewGroupSelectionMode("SINGLE");
    setNewGroupIsRequired(false);
    setShowAddGroup(false);
    return true;
  }

  async function applyTemplate(template: (typeof PRESET_TEMPLATES)[number]) {
    if (!structureEditable || busy) return;
    setBusy(true);
    setError(null);
    try {
      const groupData = await readData<Group>(
        await fetch(basePath(), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code: template.code,
            label: template.title,
            isRequired: template.isRequired,
            selectionMode: template.selectionMode,
          }),
        })
      );
      for (const choice of template.choices) {
        await readData(await fetch(`${basePath()}/${encodeURIComponent(groupData.id)}/choices`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code: choice.code,
            label: choice.label,
            isIncluded: true,
          }),
        }));
      }
      await refreshAfterSave(reload);
      toast.success(
        translateUi("Option group '{name}' created with preset choices.", {
          name: translateUi(template.title),
        })
      );
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to create template option group.");
      toast.error(translateUi(msg));
    } finally {
      setBusy(false);
    }
  }

  async function createChoice(event: FormEvent<HTMLFormElement>, groupId: string) {
    event.preventDefault();
    if (!structureEditable) return false;
    const finalCode = (newChoiceCode || slugifyCode(newChoiceLabel) || "CHOICE_" + crypto.randomUUID().slice(0, 8)).trim().toUpperCase();
    const finalLabel = newChoiceLabel.trim();
    if (!finalCode || !finalLabel) return false;
    const saved = await mutate(
      `${basePath()}/${encodeURIComponent(groupId)}/choices`,
      "POST",
      {
        code: finalCode,
        label: finalLabel,
        isIncluded: newChoiceIsIncluded,
      },
      "Choice created. Add its global price if it is paid."
    );
    if (!saved) return false;
    setNewChoiceLabel("");
    setNewChoiceCode("");
    setNewChoiceCodeTouched(false);
    setNewChoiceIsIncluded(true);
    setAddingChoiceGroupId(null);
    return true;
  }

  async function updateGroup(event: FormEvent<HTMLFormElement>, groupId: string) {
    event.preventDefault();
    if (!structureEditable) return false;
    const data = new FormData(event.currentTarget);
    const saved = await mutate(
      `${basePath()}/${encodeURIComponent(groupId)}`,
      "PATCH",
      {
        label: String(data.get("label") ?? "").trim(),
        selectionMode: String(data.get("selectionMode") ?? "SINGLE"),
      },
      "Option group updated."
    );
    if (!saved) return false;
    setEditingGroupId(null);
    return true;
  }

  async function updateChoice(event: FormEvent<HTMLFormElement>, choiceId: string) {
    event.preventDefault();
    if (!structureEditable) return false;
    const data = new FormData(event.currentTarget);
    const saved = await mutate(
      `${basePath()}/choices/${encodeURIComponent(choiceId)}`,
      "PATCH",
      {
        label: String(data.get("label") ?? "").trim(),
      },
      "Choice updated."
    );
    if (!saved) return false;
    setEditingChoiceId(null);
    return true;
  }

  async function setPrice(event: FormEvent<HTMLFormElement>, choiceId: string, partner = false) {
    event.preventDefault();
    if (!priceEditable || (partner && !partnerId)) return false;
    const data = new FormData(event.currentTarget);
    const path = `${basePath()}/choices/${encodeURIComponent(choiceId)}/${
      partner ? `partner-prices/${encodeURIComponent(partnerId)}` : "base-prices"
    }`;
    return await mutate(
      path,
      "POST",
      {
        unit: String(data.get("unit") ?? ""),
        amount: String(data.get("amount") ?? ""),
      },
      partner
        ? "Partner option price saved as a new version."
        : "Global option price saved as a new version."
    );
  }

  async function clearPartnerPrice(choiceId: string, unit: string) {
    if (!partnerId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `${basePath()}/choices/${encodeURIComponent(choiceId)}/partner-prices/${encodeURIComponent(
          partnerId
        )}/${encodeURIComponent(unit)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error(`Unable to clear Partner price (${response.status}).`);
      await refreshAfterSave(reload);
      toast.success(translateUi("Partner price cleared; the global price now applies."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to clear Partner price.");
      toast.error(translateUi(msg));
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory(choiceId: string) {
    try {
      const query = partnerId ? `?partnerCompanyId=${encodeURIComponent(partnerId)}` : "";
      const data = await fetch(
        `${basePath()}/choices/${encodeURIComponent(choiceId)}/history${query}`,
        { cache: "no-store" }
      ).then(readData<HistoryType>);
      setHistory({ choiceId, data });
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to load price history.");
      toast.error(translateUi(msg));
    }
  }

  return (
    <div id="product-options-editor" ref={(node) => {
      editorRef.current = node;
      if (node) (node as CatalogEditorElement).__submitAsync = async () => {
        const pending = [...node.querySelectorAll<HTMLFormElement>('form[data-editor-dirty=true]')];
        for (const form of pending) if (!(await (form as CatalogEditorElement).__submitAsync?.())) return false;
        syncDirty(); return true;
      };
    }} onChange={(event) => {
      const form = (event.target as HTMLElement).closest("form");
      if (form) { form.dataset["editorDirty"] = "true"; dirtyChange.current?.(true); }
    }} onInvalid={() => setError(translateUi("Check the highlighted option fields. Enter a valid title, code, and price before saving."))} className="space-y-4">
      {/* Product & Partner Select Bar */}
      {!hideProductSelect ? (
        <Card className="shadow-xs">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Layers className="size-4 text-primary" />
              <T source="Product options" />
            </CardTitle>
            <CardDescription className="text-xs">
              <T source="Configure required or optional choices. Included choices are free; paid choices have global and optional Partner prices." />
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 p-4 pt-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold">
              <span><T source="Product" /></span>
              <Select
                className={selectClass}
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
            <label className="space-y-1 text-xs font-semibold">
              <span><T source="Partner price view" /></span>
              <Select
                className={selectClass}
                value={partnerId}
                onChange={(event) => setPartnerId(event.target.value)}
              >
                <option value="">{translateUi("Global prices only")}</option>
                {partners.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName ?? item.legalName}
                  </option>
                ))}
              </Select>
            </label>
          </CardContent>
        </Card>
      ) : (
        /* Dialog Mode Header & Action Bar */
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl border border-border bg-card shadow-2xs">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center">
              <Layers className="size-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-foreground">
                <T source="Guest questions & options" />
              </h3>
              <p className="text-[11px] text-muted-foreground">
                <T source="Ask travelers questions or provide tour variations during booking (e.g. meal preferences, equipment sizes, pickup areas)." />
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {groups.length > 0 && groups.some((g) => g.choices.some((c) => !c.isIncluded || c.prices.length > 0)) && partners.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs">
                <Building2 className="size-3.5 text-muted-foreground" />
                <Select
                  className="h-9 max-w-[11rem] rounded-xl border border-input/80 bg-background px-2.5 text-xs font-medium shadow-2xs"
                  value={partnerId}
                  onChange={(event) => setPartnerId(event.target.value)}
                >
                  <option value="">{translateUi("Global prices only")}</option>
                  {partners.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.displayName ?? item.legalName}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <Button permission="tours.edit"
              type="button"
              size="sm"
              disabled={!structureEditable || busy}
              onClick={() => setShowAddGroup((v) => !v)}
              className="text-xs h-8 font-semibold gap-1.5"
            >
              <Plus className="size-3.5" />
              <T source="Add option group" />
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 border border-destructive/20 p-3 rounded-xl"
        >
          <AlertCircle className="size-4 shrink-0" />
          <p>{translateUi(String(error ?? ""))}</p>
          {productId && !structureEditable && <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => { void reload().catch(cause => setError(requestErrorMessage(cause, "Unable to load options."))); }}><T source="Reload latest details" /></Button>}
        </div>
      )}

      {/* Add Option Group Collapsible Card */}
      {showAddGroup && product && (
        <div className="rounded-2xl border border-[#d4af37]/40 bg-amber-500/[0.04] p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-border/80 pb-3">
            <div className="flex items-center gap-2">
              <div className="size-7 rounded-lg bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center">
                <Sparkles className="size-3.5" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-foreground">
                  <T source="New option group" />
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  <T source="Create a new question or selection group for this tour." />
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowAddGroup(false)}
              className="size-7 p-0 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </div>

          <form ref={node => bindCatalogForm(node, createGroup, syncDirty)} onSubmit={submitCatalogForm} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold text-foreground">
                  <T source="Question / Title *" />
                </label>
                <Input
                  name="label"
                  value={newGroupLabel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewGroupLabel(val);
                    if (!newGroupCodeTouched) {
                      setNewGroupCode(slugifyCode(val));
                    }
                  }}
                  placeholder={translateUi("e.g. Select your meal preference")}
                  minLength={2}
                  maxLength={120}
                  required
                  disabled={!structureEditable || busy}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">
                  <T source="Selection mode" />
                </label>
                <Select
                  name="selectionMode"
                  value={newGroupSelectionMode}
                  onChange={(e) => setNewGroupSelectionMode(e.target.value as "SINGLE" | "MULTI")}
                  className={selectClass}
                  disabled={!structureEditable || busy}
                >
                  <option value="SINGLE">{translateUi("Single choice (Guest picks one)")}</option>
                  <option value="MULTI">{translateUi("Multiple choices (Guest picks any)")}</option>
                </Select>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    <T source="Group code (Identifier)" />
                  </label>
                  <span className="text-[10px] text-muted-foreground">
                    <T source="Auto-generated identifier for booking systems" />
                  </span>
                </div>
                <Input
                  name="code"
                  value={newGroupCode}
                  onChange={(e) => {
                    setNewGroupCode(e.target.value.toUpperCase());
                    setNewGroupCodeTouched(true);
                  }}
                  placeholder={translateUi("e.g. MEAL_CHOICE")}
                  minLength={2}
                  maxLength={50}
                  pattern="[A-Za-z][A-Za-z0-9_-]*"
                  title={translateUi("Leave empty to generate a code. Custom codes must start with a letter and use letters, numbers, underscores or hyphens.")}
                  disabled={!structureEditable || busy}
                  className="h-9 text-xs font-mono uppercase bg-muted/20"
                />
              </div>

              <div className="space-y-1 flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer select-none">
                  <input
                    name="isRequired"
                    type="checkbox"
                    checked={newGroupIsRequired}
                    onChange={(e) => setNewGroupIsRequired(e.target.checked)}
                    disabled={!structureEditable || busy}
                    className="rounded border-input text-primary focus:ring-primary size-4"
                  />
                  <span><T source="Required selection (Guest must choose before checkout)" /></span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowAddGroup(false);
                  setNewGroupLabel("");
                  setNewGroupCode("");
                  setNewGroupCodeTouched(false);
                }}
                className="text-xs h-9"
              >
                <T source="Cancel" />
              </Button>
              <Button permission="tours.edit"
                type="submit"
                size="sm"
                disabled={!structureEditable || busy || !newGroupLabel.trim()}
                className="text-xs h-9 font-semibold gap-1.5"
              >
                <Plus className="size-3.5" />
                <T source="Create option group" />
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Loading Skeleton or Content */}
      {loadedProductId !== productId ? (
        <TabLoadingSkeleton
          type="options"
          title={translateUi("Custom options & choices")}
          description={translateUi("Loading option groups, choices, and pricing tiers…")}
        />
      ) : (
        <>
          {/* Empty State with 1-Click Preset Templates */}
          {groups.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border p-6 sm:p-8 text-center space-y-6 bg-muted/10">
              <div className="space-y-2 max-w-lg mx-auto">
                <div className="size-12 rounded-2xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center mx-auto">
                  <Layers className="size-6" />
                </div>
                <h4 className="text-sm sm:text-base font-bold text-foreground">
                  <T source="No guest options configured yet" />
                </h4>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <T source="Options let you ask questions or collect traveler preferences when booking. Get started quickly with a popular preset below or create your own." />
                </p>
              </div>

              {/* 1-Click Preset Templates Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl mx-auto text-start">
                {PRESET_TEMPLATES.map((tpl) => (
                  <div
                    key={tpl.code}
                    className="rounded-xl border border-border bg-card p-4 space-y-3 flex flex-col justify-between shadow-2xs hover:border-[#d4af37]/50 transition"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{tpl.icon}</span>
                        <h5 className="text-xs font-bold text-foreground">
                          <T source={tpl.title} />
                        </h5>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        <T source={tpl.description} />
                      </p>
                      <div className="flex items-center gap-1.5 pt-1">
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                          {tpl.isRequired ? translateUi("Required") : translateUi("Optional")}
                        </Badge>
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                          <T source="{count} choices" values={{ count: tpl.choices.length }} />
                        </Badge>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!structureEditable || busy}
                      onClick={() => void applyTemplate(tpl)}
                      className="w-full text-xs font-semibold h-8 gap-1.5 hover:bg-[#d4af37]/10 hover:text-[#8a6d1f] dark:hover:text-[#d4af37]"
                    >
                      <Sparkles className="size-3 text-[#8a6d1f] dark:text-[#d4af37]" />
                      <T source="Use template" />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-border/60 flex items-center justify-center gap-2">
                <Button permission="tours.edit"
                  type="button"
                  size="sm"
                  disabled={!structureEditable || busy}
                  onClick={() => setShowAddGroup(true)}
                  className="text-xs font-semibold gap-1.5 h-8 px-4"
                >
                  <Plus className="size-3.5" />
                  <T source="Create custom option group" />
                </Button>
              </div>
            </div>
          )}

      {/* Option Groups List */}
      <div className="space-y-4">
        {groups.map((group) => (
          <div
            key={group.id}
            className={cn(
              "rounded-2xl border transition-all p-4 sm:p-5 space-y-4 shadow-xs",
              group.isActive ? "border-border bg-card" : "border-border/60 bg-muted/20 opacity-80"
            )}
          >
            {/* Group Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-3.5">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs uppercase px-2.5 py-0.5 rounded-lg border border-border bg-muted/40 font-semibold text-foreground">
                    {group.code}
                  </span>
                  <h4 className="text-sm sm:text-base font-bold text-foreground">
                    {group.localizedLabel ?? group.label}
                  </h4>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline" className="text-[11px] font-normal px-2 py-0">
                    {group.selectionMode === "SINGLE"
                      ? translateUi("Single choice")
                      : translateUi("Multiple choices")}
                  </Badge>
                  <span>·</span>
                  <Badge
                    variant={group.isRequired ? "default" : "outline"}
                    className={cn(
                      "text-[11px] px-2 py-0",
                      group.isRequired ? "bg-[#d4af37] text-[#0b1329] font-bold" : ""
                    )}
                  >
                    {group.isRequired ? translateUi("Required") : translateUi("Optional")}
                  </Badge>
                  <span>·</span>
                  <Badge
                    variant={group.isActive ? "success" : "outline"}
                    className="text-[11px] px-2 py-0"
                  >
                    {group.isActive ? translateUi("Active") : translateUi("Inactive")}
                  </Badge>
                </div>
              </div>

              {/* Group Action Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!structureEditable || busy}
                  onClick={() => setEditingGroupId(editingGroupId === group.id ? null : group.id)}
                  className="text-xs h-8 px-2.5 gap-1.5 font-medium"
                >
                  <Pencil className="size-3.5" />
                  <T source="Edit" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!structureEditable || busy}
                  onClick={() =>
                    mutate(
                      `${basePath()}/${encodeURIComponent(group.id)}`,
                      "PATCH",
                      { isRequired: !group.isRequired },
                      "Requirement updated."
                    )
                  }
                  className="text-xs h-8 px-2.5 font-medium text-muted-foreground hover:text-foreground"
                >
                  {group.isRequired ? translateUi("Make optional") : translateUi("Make required")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!structureEditable || busy}
                  onClick={() =>
                    mutate(
                      `${basePath()}/${encodeURIComponent(group.id)}`,
                      "PATCH",
                      { isActive: !group.isActive },
                      "Group status updated."
                    )
                  }
                  className="text-xs h-8 px-2.5 font-medium text-muted-foreground hover:text-foreground"
                >
                  {group.isActive ? translateUi("Deactivate") : translateUi("Activate")}
                </Button>
                <Button permission="tours.edit"
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!structureEditable || busy}
                  onClick={() => deleteGroup(group)}
                  aria-label={translateUi("Delete option group")}
                  title={translateUi("Delete option group")}
                  className="text-xs h-8 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>

            {/* Edit Group Drawer */}
            {editingGroupId === group.id && (
              <form
                key={`${group.id}-${group.label}-${group.selectionMode}`}
                ref={node => bindCatalogForm(node, event => updateGroup(event, group.id), syncDirty)}
                onSubmit={submitCatalogForm}
                className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-foreground">
                    <T source="Edit option group" />
                  </h5>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingGroupId(null)}
                    className="size-6 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-semibold text-foreground">
                    <span><T source="Question / Title" /></span>
                    <Input
                      name="label"
                      defaultValue={group.label}
                      minLength={2}
                      maxLength={120}
                      required
                      disabled={!structureEditable || busy}
                      className="h-8 text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-foreground">
                    <span><T source="Selection mode" /></span>
                    <Select
                      name="selectionMode"
                      defaultValue={group.selectionMode}
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                      disabled={!structureEditable || busy}
                    >
                      <option value="SINGLE">{translateUi("Choose one")}</option>
                      <option value="MULTI">{translateUi("Choose multiple")}</option>
                    </Select>
                  </label>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingGroupId(null)}
                    className="text-xs h-8"
                  >
                    <T source="Cancel" />
                  </Button>
                  <Button permission="tours.edit"
                    type="submit"
                    size="sm"
                    disabled={!structureEditable || busy}
                    className="text-xs h-8 font-semibold"
                  >
                    <T source="Save changes" />
                  </Button>
                </div>
              </form>
            )}

            {/* Choices Section Header */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                  <T source="Choices" />
                </span>
                <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                  {group.choices.length}
                </Badge>
              </div>
              <Button permission="tours.edit"
                type="button"
                size="sm"
                variant="outline"
                disabled={!structureEditable || busy}
                onClick={() =>
                  setAddingChoiceGroupId(addingChoiceGroupId === group.id ? null : group.id)
                }
                className="text-xs h-7 px-2.5 gap-1 font-semibold"
              >
                <Plus className="size-3" />
                <T source="Add choice" />
              </Button>
            </div>

            {/* Add Choice Inline Card */}
            {addingChoiceGroupId === group.id && (
              <form
                ref={node => bindCatalogForm(node, event => createChoice(event, group.id), syncDirty)}
                onSubmit={submitCatalogForm}
                className="p-3.5 rounded-xl bg-primary/[0.03] border border-primary/20 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Plus className="size-3.5 text-primary" />
                    <T source="New choice" />
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAddingChoiceGroupId(null);
                      setNewChoiceLabel("");
                      setNewChoiceCode("");
                      setNewChoiceCodeTouched(false);
                      setNewChoiceIsIncluded(true);
                    }}
                    className="size-6 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-foreground"><T source="Choice label / name *" /></span>
                    <Input
                      name="label"
                      value={newChoiceLabel}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewChoiceLabel(val);
                        if (!newChoiceCodeTouched) {
                          setNewChoiceCode(slugifyCode(val));
                        }
                      }}
                      placeholder={translateUi("e.g. Vegetarian meal")}
                      minLength={2}
                      maxLength={120}
                      required
                      disabled={!structureEditable || busy}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-muted-foreground"><T source="Choice code" /></span>
                      <span className="text-[10px] text-muted-foreground"><T source="Auto-slugged" /></span>
                    </div>
                    <Input
                      name="code"
                      value={newChoiceCode}
                      onChange={(e) => {
                        setNewChoiceCode(e.target.value.toUpperCase());
                        setNewChoiceCodeTouched(true);
                      }}
                      placeholder={translateUi("e.g. VEGETARIAN")}
                      minLength={2}
                      maxLength={50}
                      pattern="[A-Za-z][A-Za-z0-9_-]*"
                      title={translateUi("Leave empty to generate a code. Custom codes must start with a letter and use letters, numbers, underscores or hyphens.")}
                      disabled={!structureEditable || busy}
                      className="h-8 text-xs font-mono uppercase bg-muted/20"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer select-none">
                    <input
                      name="isIncluded"
                      type="checkbox"
                      checked={newChoiceIsIncluded}
                      onChange={(e) => setNewChoiceIsIncluded(e.target.checked)}
                      disabled={!structureEditable || busy}
                      className="rounded border-input text-primary focus:ring-primary size-4"
                    />
                    <span><T source="Included at no extra charge (Free)" /></span>
                  </label>
                  <div className="flex items-center gap-2 ml-auto">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setAddingChoiceGroupId(null);
                        setNewChoiceLabel("");
                        setNewChoiceCode("");
                        setNewChoiceCodeTouched(false);
                        setNewChoiceIsIncluded(true);
                      }}
                      className="text-xs h-7"
                    >
                      <T source="Cancel" />
                    </Button>
                    <Button permission="tours.edit"
                      type="submit"
                      size="sm"
                      disabled={!structureEditable || busy || !newChoiceLabel.trim()}
                      className="text-xs h-7 font-semibold gap-1"
                    >
                      <Plus className="size-3" />
                      <T source="Create choice" />
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* Choices Empty State */}
            {group.choices.length === 0 && addingChoiceGroupId !== group.id && (
              <p className="text-xs text-muted-foreground py-2 text-center italic">
                <T source="No choices added to this group yet. Click '+ Add choice' to configure guest choices." />
              </p>
            )}

            {/* Choices List */}
            <div className="space-y-2.5 pt-1">
              {group.choices.map((choice) => (
                <div
                  key={choice.id}
                  className="rounded-xl border border-border/80 bg-background/80 p-3 sm:p-3.5 space-y-3 shadow-2xs"
                >
                  {/* Choice Row Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded-md border border-border bg-muted/30 font-semibold">
                        {choice.code}
                      </span>
                      <span className="font-bold text-xs sm:text-sm text-foreground">
                        {choice.localizedLabel ?? choice.label}
                      </span>
                      <Badge
                        variant={choice.isIncluded ? "success" : "default"}
                        className="text-[10px] px-2 py-0 font-medium"
                      >
                        {choice.isIncluded ? translateUi("Included (Free)") : translateUi("Paid choice")}
                      </Badge>
                      {!choice.isActive && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-muted-foreground">
                          {translateUi("Inactive")}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={!structureEditable || busy}
                        onClick={() =>
                          setEditingChoiceId(editingChoiceId === choice.id ? null : choice.id)
                        }
                        aria-label={translateUi("Rename choice")}
                        title={translateUi("Rename choice")}
                        className="size-7 p-0 text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={!structureEditable || busy}
                        onClick={() =>
                          mutate(
                            `${basePath()}/choices/${encodeURIComponent(choice.id)}`,
                            "PATCH",
                            { isActive: !choice.isActive },
                            "Choice status updated."
                          )
                        }
                        className="text-[11px] h-7 px-2 text-muted-foreground hover:text-foreground"
                      >
                        {choice.isActive ? translateUi("Deactivate") : translateUi("Activate")}
                      </Button>
                      <Button permission="tours.edit"
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={!structureEditable || busy}
                        onClick={() => deleteChoice(choice)}
                        aria-label={translateUi("Delete choice")}
                        title={translateUi("Delete choice")}
                        className="size-7 p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </div>

                  {/* Rename choice form */}
                  {editingChoiceId === choice.id && (
                    <form
                      key={`${choice.id}-${choice.label}`}
                      ref={node => bindCatalogForm(node, event => updateChoice(event, choice.id), syncDirty)}
                      onSubmit={submitCatalogForm}
                      className="flex flex-wrap gap-2 items-center p-2.5 rounded-lg bg-muted/30 border border-border"
                    >
                      <Input
                        name="label"
                        defaultValue={choice.label}
                        minLength={2}
                        maxLength={120}
                        required
                        disabled={!structureEditable || busy}
                        className="h-8 max-w-sm text-xs"
                        aria-label={translateUi("{code} choice label", { code: choice.code })}
                      />
                      <Button permission="tours.edit"
                        type="submit"
                        size="sm"
                        disabled={!structureEditable || busy}
                        className="text-xs h-8"
                      >
                        <T source="Save" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingChoiceId(null)}
                        className="text-xs h-8"
                      >
                        <T source="Cancel" />
                      </Button>
                    </form>
                  )}

                  {/* Pricing for Paid Choices */}
                  {!choice.isIncluded && (
                    <div className="space-y-3 pt-2 border-t border-border/60">
                      {/* Price Badges */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {choice.prices.length ? (
                          choice.prices.map((price) => (
                            <span
                              key={price.unit}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs font-semibold text-foreground shadow-2xs"
                            >
                              <span>
                                {localizedCode(price.unit, translateUi)}: {price.effectiveAmount}{" "}
                                <T source="USD" />
                              </span>
                              <Badge
                                variant={price.partnerAmount !== null ? "success" : "outline"}
                                className="text-[10px] px-1.5 py-0"
                              >
                                {price.partnerAmount !== null
                                  ? translateUi("(Partner)")
                                  : translateUi("(Global)")}
                              </Badge>
                              {price.partnerAmount !== null && partnerId && (
                                <button
                                  type="button"
                                  className="ml-1 text-destructive hover:underline text-[11px] font-medium cursor-pointer"
                                  disabled={busy}
                                  onClick={() => clearPartnerPrice(choice.id, price.unit)}
                                >
                                  <T source="Clear" />
                                </button>
                              )}
                            </span>
                          ))
                        ) : (
                          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-lg">
                            <AlertCircle className="size-3.5 shrink-0" />
                            <span><T source="Set a global price before publishing this tour." /></span>
                          </div>
                        )}
                      </div>

                      {/* Set Pricing Grid */}
                      <div className="grid gap-3 sm:grid-cols-2 pt-1">
                        {/* Set Global Price */}
                        <form
                          ref={node => bindCatalogForm(node, event => setPrice(event, choice.id), syncDirty)}
                          onSubmit={submitCatalogForm}
                          className="flex flex-wrap items-end gap-2 p-2.5 rounded-xl border border-border bg-muted/20"
                        >
                          <div className="space-y-1 min-w-[5.5rem]">
                            <span className="text-[11px] font-semibold text-muted-foreground">
                              <T source="Unit" />
                            </span>
                            <Select
                              name="unit"
                              className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs"
                              disabled={!priceEditable || busy}
                            >
                              {units.map((unit) => (
                                <option key={unit} value={unit}>
                                  {localizedCode(unit, translateUi)}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div className="space-y-1 min-w-[6.5rem]">
                            <span className="text-[11px] font-semibold text-muted-foreground">
                              <T source="Global USD" />
                            </span>
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                                $
                              </span>
                              <Input
                                name="amount"
                                inputMode="decimal"
                                pattern="[0-9]+(\.[0-9]{1,2})?"
                                required
                                disabled={!priceEditable || busy}
                                className="pl-6 h-8 text-xs font-semibold"
                                placeholder="0.00"
                              />
                            </div>
                          </div>
                          <Button permission="tours.pricing"
                            type="submit"
                            variant="outline"
                            size="sm"
                            disabled={!priceEditable || busy}
                            className="text-xs h-8 font-semibold shrink-0"
                          >
                            <T source="Set price" />
                          </Button>
                        </form>

                        {/* Set Partner Price */}
                        {partnerId && choice.prices.length > 0 ? (
                          <form
                            ref={node => bindCatalogForm(node, event => setPrice(event, choice.id, true), syncDirty)}
                            onSubmit={submitCatalogForm}
                            className="flex flex-wrap items-end gap-2 p-2.5 rounded-xl border border-primary/20 bg-primary/[0.02]"
                          >
                            <div className="space-y-1 min-w-[5.5rem]">
                              <span className="text-[11px] font-semibold text-muted-foreground">
                                <T source="Unit" />
                              </span>
                              <Select
                                name="unit"
                                className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs"
                                disabled={!priceEditable || busy}
                              >
                                {choice.prices.map((price) => (
                                  <option key={price.unit} value={price.unit}>
                                    {localizedCode(price.unit, translateUi)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                            <div className="space-y-1 min-w-[6.5rem]">
                              <span className="text-[11px] font-semibold text-muted-foreground">
                                <T source="Partner USD" />
                              </span>
                              <div className="relative">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                                  $
                                </span>
                                <Input
                                  name="amount"
                                  inputMode="decimal"
                                  pattern="[0-9]+(\.[0-9]{1,2})?"
                                  required
                                  disabled={!priceEditable || busy}
                                  className="pl-6 h-8 text-xs font-semibold"
                                  placeholder="0.00"
                                />
                              </div>
                            </div>
                            <Button permission="tours.pricing"
                              type="submit"
                              variant="default"
                              size="sm"
                              disabled={!priceEditable || busy}
                              className="text-xs h-8 font-semibold shrink-0"
                            >
                              <T source="Set Partner price" />
                            </Button>
                          </form>
                        ) : null}
                      </div>

                      {/* History Details */}
                      <div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => loadHistory(choice.id)}
                          className="text-xs h-7 px-2 text-muted-foreground hover:text-foreground gap-1.5"
                        >
                          <History className="size-3" />
                          <T source="Price history" />
                        </Button>
                        {history?.choiceId === choice.id && (
                          <div className="text-[11px] text-muted-foreground space-y-1 mt-1.5 pl-3 border-l-2 border-primary/30">
                            {[
                              ...history.data.basePrices.map((price) => ({
                                ...price,
                                source: "Global",
                              })),
                              ...history.data.partnerPrices.map((price) => ({
                                ...price,
                                source: "Partner",
                              })),
                            ].map((price) => (
                              <p key={price.id}>
                                <span className="font-semibold text-foreground">{price.source}</span>{" "}
                                {localizedCode(price.unit, translateUi)}: ${price.amount}{" "}
                                <T source="USD" /> · <T source="from" />{" "}
                                {uiDateTimeFormat(currentUiLocale()).format(new Date(price.effectiveFrom))}{" "}
                                {price.effectiveTo ? (
                                  <T
                                    source="until {value0}"
                                    values={{
                                      value0: uiDateTimeFormat(currentUiLocale()).format(new Date(price.effectiveTo)),
                                    }}
                                  />
                                ) : (
                                  <span className="text-primary font-semibold">(<T source="current" />)</span>
                                )}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  )}
</div>
  );
}
