"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import { Select } from "@/components/ui/select";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { T, useT } from "@/components/localization-provider";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Save, LoaderCircle, CheckCircle2, AlertCircle, Baby, User, Users } from "lucide-react";
import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";

type Product = Readonly<{ id: string; name: string; code: string; status: string }>;
type AgeBand = Readonly<{
  code: "INFANT" | "CHILD" | "ADULT";
  minAgeYears: number;
  maxAgeYears: number | null;
}>;

const readData = readApiData;

export function ProductAgeBandManagement({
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
  const [loadedProductId, setLoadedProductId] = useState("");
  const [infantMax, setInfantMax] = useState("2");
  const [childMax, setChildMax] = useState("11");
  const [saved, setSaved] = useState<readonly AgeBand[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        if (!active) return;
        setProducts(rows);
        setProductId((current) => initialProductId || current || rows[0]?.id || "");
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
    setLoadedProductId("");
    setSaved([]);
    setError(null);
    fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/age-bands`, {
      cache: "no-store",
    })
      .then(readData<readonly AgeBand[]>)
      .then((bands) => {
        if (!active) return;
        setSaved(bands);
        setInfantMax(String(bands.find((band) => band.code === "INFANT")?.maxAgeYears ?? 2));
        setChildMax(String(bands.find((band) => band.code === "CHILD")?.maxAgeYears ?? 11));
        setLoadedProductId(productId);
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load age rules."));
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const product = products.find((item) => item.id === productId);
  const editable = loadedProductId === productId;
  const infant = Number(infantMax);
  const child = Number(childMax);
  const valid =
    infantMax !== "" &&
    childMax !== "" &&
    Number.isInteger(infant) &&
    Number.isInteger(child) &&
    infant >= 0 &&
    child > infant &&
    child <= 129;

  async function save(event?: FormEvent<HTMLFormElement>): Promise<boolean> {
    if (event) event.preventDefault();
    if (!productId || !editable) return true;
    if (!valid) {
      toast.error(translateUi("Child maximum must be greater than Infant maximum and at most 129."));
      return false;
    }
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/platform/catalog/products/${encodeURIComponent(productId)}/age-bands`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            bands: [
              { code: "INFANT", minAgeYears: 0, maxAgeYears: infant },
              { code: "CHILD", minAgeYears: infant + 1, maxAgeYears: child },
              { code: "ADULT", minAgeYears: child + 1, maxAgeYears: null },
            ],
          }),
        }
      );
      if (!response.ok) {
        throw new Error(translateUi("Unable to save age rules ({status}).", { status: response.status }));
      }
      setSaved(await readData<readonly AgeBand[]>(response));
      toast.success(translateUi("Age rules saved. Readiness now uses these ranges."));
      onDirtyChange?.(false);
      await completeSavedCallback(() => onSaved?.());
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to save age rules.");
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
              <Baby className="size-4 text-primary" />
              <T source="Product age rules" />
            </CardTitle>
            <CardDescription className="text-xs">
              <T source="Set the age at which Infant ends and Child ends. Adult begins the following year and has no upper limit." />
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-2">
            <label className="grid max-w-xl gap-1 text-xs font-semibold">
              <span><T source="Product" /></span>
              <Select
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs"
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

      {productId && loadedProductId !== productId ? (
        <TabLoadingSkeleton
          type="policies"
          title={translateUi("Passenger age rules & classifications")}
          description={translateUi("Loading age ranges, child thresholds, and pricing band settings…")}
        />
      ) : product ? (
        <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-xs">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Baby className="size-4 text-primary" />
                <T source="Passenger age bands" />
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                <T source="Define cutoff ages for infants, children, and adults. Pricing and manifest tickets adapt automatically." />
              </p>
            </div>
            {saved.length === 3 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
                <CheckCircle2 className="size-3.5" />
                <T source="Age rules configured" />
              </span>
            )}
          </div>

          {/* Interactive Visual Age Range Strip */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              <T source="Current age classification" />
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Infant Band */}
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-1 transition">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                    <Baby className="size-3.5" />
                    <T source="Infant" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600/80 dark:text-sky-400/80 bg-sky-500/10 px-1.5 py-0.5 rounded">
                    <T source="Free / Reduced" />
                  </span>
                </div>
                <p className="text-base font-extrabold text-foreground">
                  {valid ? (
                    <span>
                      0 – {infant} <span className="text-xs font-normal text-muted-foreground"><T source="years" /></span>
                    </span>
                  ) : (
                    "—"
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  <T source="From birth through age {age}" values={{ age: String(infant) }} />
                </p>
              </div>

              {/* Child Band */}
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-1 transition">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                    <User className="size-3.5" />
                    <T source="Child" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600/80 dark:text-amber-400/80 bg-amber-500/10 px-1.5 py-0.5 rounded">
                    <T source="Child rate" />
                  </span>
                </div>
                <p className="text-base font-extrabold text-foreground">
                  {valid ? (
                    <span>
                      {infant + 1} – {child} <span className="text-xs font-normal text-muted-foreground"><T source="years" /></span>
                    </span>
                  ) : (
                    "—"
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  <T source="Ages {from} through {to}" values={{ from: String(infant + 1), to: String(child) }} />
                </p>
              </div>

              {/* Adult Band */}
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-1 transition">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                    <Users className="size-3.5" />
                    <T source="Adult" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-primary/80 bg-primary/10 px-1.5 py-0.5 rounded">
                    <T source="Standard rate" />
                  </span>
                </div>
                <p className="text-base font-extrabold text-foreground">
                  {valid ? (
                    <span>
                      {child + 1}+ <span className="text-xs font-normal text-muted-foreground"><T source="years" /></span>
                    </span>
                  ) : (
                    "—"
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  <T source="Ages {from} and older" values={{ from: String(child + 1) }} />
                </p>
              </div>
            </div>
          </div>

          {/* Form */}
          <form
            id="product-age-bands-form"
            ref={(node) => {
              if (node) {
                (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () => save();
              }
            }}
            onSubmit={save}
            className="space-y-4 pt-1"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold text-foreground">
                <span><T source="Infant maximum age (years)" /></span>
                <Input
                  type="number"
                  min={0}
                  max={128}
                  step={1}
                  value={infantMax}
                  onChange={(event) => {
                    setInfantMax(event.target.value);
                    onDirtyChange?.(true);
                  }}
                  disabled={!editable || busy}
                  required
                  className="h-9 text-xs"
                />
              </label>

              <label className="space-y-1 text-xs font-semibold text-foreground">
                <span><T source="Child maximum age (years)" /></span>
                <Input
                  type="number"
                  min={1}
                  max={129}
                  step={1}
                  value={childMax}
                  onChange={(event) => {
                    setChildMax(event.target.value);
                    onDirtyChange?.(true);
                  }}
                  disabled={!editable || busy}
                  required
                  className="h-9 text-xs"
                />
              </label>
            </div>

            {!valid && (
              <p className="text-xs font-medium text-destructive">
                <T source="Child maximum must be greater than Infant maximum and at most 129." />
              </p>
            )}

            {!embedded && (
              <div className="flex justify-end pt-2 border-t border-border">
                <Button permission="tours.edit"
                  type="submit"
                  disabled={!editable || busy || !valid}
                  className="text-xs h-9 font-semibold gap-1.5"
                >
                  {busy ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  {busy ? <T source="Saving…" /> : <T source="Save age rules" />}
                </Button>
              </div>
            )}
          </form>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
          <T source="Create a product to add age rules." />
        </div>
      )}
    </div>
  );
}
