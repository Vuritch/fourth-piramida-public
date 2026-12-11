"use client";
import { completeSavedCallback, refreshAfterSave } from "@/lib/saved-refresh";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, fetchApiResponse as fetch, fetchApiPageResponse as fetchPage } from "@/lib/api-fetch";

import { LocalizedCode } from "@/components/localized-code";
import { T, useT } from "@/components/localization-provider";
import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";
import { toast } from "@/components/ui/toast";



import {
  AlertTriangle,
  ArrowUp,
  BadgeDollarSign,
  Building2,
  ChevronDown,
  CircleDollarSign,
  Info,
  LoaderCircle,
  RotateCcw,
  Save,
  ShieldCheck,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";

const chargeUnits = [
  "ADULT",
  "CHILD",
  "INFANT",
  "UNIT",
] as const;

type ChargeUnit = (typeof chargeUnits)[number];

type Product = Readonly<{
  id: string;
  code: string;
  name: string;
  bookingUnit:
    | "PER_PERSON"
    | "PER_VEHICLE"
    | "PER_GROUP"
    | "MIXED";
  status:
    | "DRAFT"
    | "PUBLISHED"
    | "UNPUBLISHED"
    | "ARCHIVED";
}>;

type Partner = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
}>;

type BasePrice = Readonly<{
  id: string;
  productId: string;
  chargeUnit: ChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: string;
  effectiveTo: string | null;
  isCurrent: boolean;
}>;

type PartnerOverride = Readonly<{
  id: string;
  partnerCompanyId: string;
  productId: string;
  chargeUnit: ChargeUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: string;
  effectiveTo: string | null;
  isCurrent: boolean;
}>;

type EffectivePriceLine = Readonly<{
  chargeUnit: ChargeUnit;
  configured: boolean;
  source:
    | "PARTNER_OVERRIDE"
    | "GLOBAL_BASE"
    | "UNCONFIGURED";
  effectivePrice: Readonly<{
    amount: string;
    currencyCode: "USD";
  }> | null;
  basePrice: Readonly<{
    id: string;
    amount: string;
    currencyCode: "USD";
    effectiveFrom: string;
  }> | null;
  partnerOverride: Readonly<{
    id: string;
    amount: string;
    currencyCode: "USD";
    effectiveFrom: string;
  }> | null;
}>;

type EffectivePricing = Readonly<{
  product: Readonly<{
    id: string;
    code: string;
    name: string;
    bookingUnit: Product["bookingUnit"];
    status: string;
  }>;
  partnerCompany: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    status: string;
  }>;
  currencyCode: "USD";
  prices: readonly EffectivePriceLine[];
  fullyConfigured: boolean;
}>;

type DataResponse<T> = Readonly<{
  data: T;
}>;


function allowedChargeUnits(
  _bookingUnit?: Product["bookingUnit"],
): readonly ChargeUnit[] {
  return ["ADULT", "CHILD", "INFANT"];
}

async function readError(
  response: Response,
  fallback: string,
): Promise<string> {
  const payload = (await response.json().catch(() => null)) as
    | { message?: string }
    | null;

  return payload?.message ?? fallback;
}

function sourceBadge(
  source: EffectivePriceLine["source"],
) {
  switch (source) {
    case "PARTNER_OVERRIDE":
      return (
        <Badge variant="success"><T source={"Custom partner price"} /></Badge>
      );
    case "GLOBAL_BASE":
      return (
        <Badge variant="outline"><T source={"Global default"} /></Badge>
      );
    case "UNCONFIGURED":
      return (
        <Badge variant="warning"><T source={"Unconfigured"} /></Badge>
      );
  }
}

export function ProductPricingManagement({
  initialProductId,
  hideProductSelect = false,
  onSaved,
}: Readonly<{ initialProductId?: string; hideProductSelect?: boolean; onSaved?: () => void }> = {}) {
  const translateUi = useT();
  const [products, setProducts] =
    useState<readonly Product[]>([]);
  const [partners, setPartners] =
    useState<readonly Partner[]>([]);

  const [productId, setProductId] = useState(initialProductId ?? "");
  const [partnerCompanyId, setPartnerCompanyId] =
    useState("");

  const [basePrices, setBasePrices] =
    useState<readonly BasePrice[]>([]);
  const [overrides, setOverrides] =
    useState<readonly PartnerOverride[]>([]);
  const [effective, setEffective] =
    useState<EffectivePricing | null>(null);

  const [loadingFoundation, setLoadingFoundation] =
    useState(true);
  const [loadingPricing, setLoadingPricing] =
    useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const selectedProduct = useMemo(
    () =>
      products.find((product) => product.id === productId) ??
      null,
    [products, productId],
  );

  const selectedPartner = useMemo(
    () =>
      partners.find(
        (partner) => partner.id === partnerCompanyId,
      ) ?? null,
    [partners, partnerCompanyId],
  );

  const availableUnits = useMemo(
    () =>
      selectedProduct
        ? allowedChargeUnits(selectedProduct.bookingUnit)
        : [],
    [selectedProduct],
  );

  const currentBaseByUnit = useMemo(() => {
    const map = new Map<ChargeUnit, BasePrice>();

    for (const price of basePrices) {
      if (price.isCurrent) {
        map.set(price.chargeUnit, price);
      }
    }

    return map;
  }, [basePrices]);

  const hasAnyBasePrice = useMemo(
    () => availableUnits.some((unit) => currentBaseByUnit.has(unit)),
    [availableUnits, currentBaseByUnit],
  );

  const currentOverrideByUnit = useMemo(() => {
    const map = new Map<ChargeUnit, PartnerOverride>();

    for (const override of overrides) {
      if (
        override.isCurrent &&
        override.partnerCompanyId === partnerCompanyId
      ) {
        map.set(override.chargeUnit, override);
      }
    }

    return map;
  }, [overrides, partnerCompanyId]);

  const [partnerSearch, setPartnerSearch] = useState("");
  const partnerLookup = usePagedLookup<Partner>("/api/platform/partners/lookup", partnerSearch, partnerCompanyId);
  useEffect(() => { const rows = partnerLookup.items.filter((row) => !["REJECTED", "ARCHIVED"].includes(row.status)); setPartners(rows); setPartnerCompanyId((current) => current || rows[0]?.id || ""); }, [partnerLookup.items]);
  const loadFoundation = useCallback(async () => {
    setLoadingFoundation(true);
    setError(null);

    try {
      const [productsResponse] =
        await Promise.all([
          fetchPage(`/api/platform/catalog/products/lookup${initialProductId ? `?productId=${encodeURIComponent(initialProductId)}` : ""}`, {
            cache: "no-store",
          }),
        ]);


      if (!productsResponse.ok) {
        throw new Error(
          await readError(
            productsResponse,
            "Unable to load products for pricing.",
          ),
        );
      }

      const productPayload =
        (await productsResponse.json()) as DataResponse<
          readonly Product[]
        >;

      const selectableProducts = productPayload.data;

      setProducts(selectableProducts);

      setProductId((current) => {
        const target = initialProductId || current;
        if (
          target &&
          selectableProducts.some(
            (product) => product.id === target,
          )
        ) {
          return target;
        }

        return selectableProducts[0]?.id ?? "";
      });

    } catch (loadError) {
      setError(
        requestErrorMessage(loadError, "Unable to load the pricing workspace."),
      );
    } finally {
      setLoadingFoundation(false);
    }
  }, [initialProductId]);

  useEffect(() => {
    if (initialProductId) {
      setProductId(initialProductId);
    }
  }, [initialProductId]);

  const loadPricing = useCallback(async () => {
    if (!productId) {
      setBasePrices([]);
      setOverrides([]);
      setEffective(null);
      return;
    }

    setLoadingPricing(true);
    setError(null);

    try {
      const requests: Promise<Response>[] = [
        fetchPage(
          `/api/platform/catalog/pricing/base?currentOnly=1&productId=${encodeURIComponent(productId)}`,
          {
            cache: "no-store",
          },
        ),
        partnerCompanyId ? fetchPage(
          `/api/platform/catalog/pricing/overrides?currentOnly=1&productId=${encodeURIComponent(productId)}&partnerCompanyId=${encodeURIComponent(partnerCompanyId)}`,
          { cache: "no-store" },
        ) : Promise.resolve(Response.json({ data: { overrides: [] } })),
      ];

      if (partnerCompanyId) {
        requests.push(
          fetchPage(
            `/api/platform/catalog/pricing/effective?productId=${encodeURIComponent(productId)}&partnerCompanyId=${encodeURIComponent(partnerCompanyId)}`,
            {
              cache: "no-store",
            },
          ),
        );
      }

      const responses = await Promise.all(requests);

      for (const response of responses) {

        if (!response.ok) {
          throw new Error(
            await readError(
              response,
              "Unable to load commercial pricing.",
            ),
          );
        }
      }

      const basePayload =
        (await responses[0]!.json()) as DataResponse<{
          prices: readonly BasePrice[];
        }>;

      const overridePayload =
        (await responses[1]!.json()) as DataResponse<{
          overrides: readonly PartnerOverride[];
        }>;

      setBasePrices(basePayload.data.prices);
      setOverrides(overridePayload.data.overrides);

      if (partnerCompanyId && responses[2]) {
        const effectivePayload =
          (await responses[2].json()) as DataResponse<
            EffectivePricing
          >;

        setEffective(effectivePayload.data);
      } else {
        setEffective(null);
      }
      return true;
    } catch (loadError) {
      setError(
        requestErrorMessage(loadError, "Unable to load commercial pricing."),
      );
      return false;
    } finally {
      setLoadingPricing(false);
    }
  }, [productId, partnerCompanyId]);

  useEffect(() => {
    void loadFoundation();
  }, [loadFoundation]);

  useEffect(() => {
    void loadPricing();
  }, [loadPricing]);

  async function saveAllPricing(event?: FormEvent<HTMLFormElement>): Promise<boolean> {
    if (event) event.preventDefault();
    if (!productId) return true;
    const form = (event?.currentTarget as HTMLFormElement | undefined) || (document.getElementById("product-pricing-form") as HTMLFormElement | null);
    if (!form) return true;
    const data = new FormData(form);
    const invalidPrice = [...form.elements].find(element => element instanceof HTMLInputElement &&
      /^(amount|override)_(ADULT|CHILD|INFANT|UNIT)$/.test(element.name) && element.value.trim() && !/^\d{1,10}(?:\.\d{1,2})?$/.test(element.value.trim())) as HTMLInputElement | undefined;
    if (invalidPrice) {
      const message = translateUi("Enter a USD price of 0 or more with up to 2 decimal places.");
      setError(message); invalidPrice.setAttribute("aria-invalid", "true"); invalidPrice.focus(); toast.error(message); return false;
    }
    const busy = "pricing:all";
    let savedCount = 0;
    setBusyKey(busy);
    setError(null);
    try {
      let savedBaseCount = 0;
      let savedOverrideCount = 0;

      // 1. Save any updated global default base prices
      for (const chargeUnit of availableUnits) {
        const amount = String(data.get(`amount_${chargeUnit}`) ?? "").trim();
        const current = currentBaseByUnit.get(chargeUnit);
        if (!amount || (current && current.amount === amount)) continue;
        const response = await fetch("/api/platform/catalog/pricing/base", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ productId, chargeUnit, amount }),
        });
        if (!response.ok) {
          throw new Error(await readError(response, `Unable to update price for ${chargeUnit}.`));
        }
        savedBaseCount++;
        savedCount++;
      }

      // 2. Save any updated partner-specific prices
      const targetPartnerId = String(data.get("override_partner_id") || partnerCompanyId || "").trim();
      if (targetPartnerId) {
        for (const chargeUnit of availableUnits) {
          const val = data.get(`override_${chargeUnit}`);
          if (val === null) continue;
          const amount = String(val).trim();
          const current = currentOverrideByUnit.get(chargeUnit);
          if (amount && (!current || current.amount !== amount)) {
            const response = await fetch("/api/platform/catalog/pricing/overrides", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                productId,
                partnerCompanyId: targetPartnerId,
                chargeUnit,
                amount,
              }),
            });
            if (!response.ok) {
              throw new Error(await readError(response, `Unable to update partner override for ${chargeUnit}.`));
            }
            savedOverrideCount++;
            savedCount++;
          }
        }
      }

      await refreshAfterSave(loadPricing);
      if (savedBaseCount > 0 || savedOverrideCount > 0) {
        if (savedOverrideCount > 0 && savedBaseCount === 0) {
          toast.success(translateUi("Partner override saved successfully."));
        } else {
          toast.success(translateUi("Base prices saved successfully."));
        }
        await completeSavedCallback(() => onSaved?.());
      }
      return true;
    } catch (saveError) {
      const failure = requestErrorMessage(saveError, "Unable to update prices. Your entered amounts are retained. Please try again.");
      const msg = savedCount ? translateUi("{count} price update(s) saved. Remaining changes were not saved. {message}", { count: savedCount, message: failure }) : failure;
      toast.error(translateUi(msg));
      return false;
    } finally {
      setBusyKey(null);
    }
  }



  async function clearOverride(
    chargeUnit: ChargeUnit,
  ) {
    if (!productId || !partnerCompanyId) {
      return;
    }

    const busy = `clear:${chargeUnit}`;

    setBusyKey(busy);
    setError(null);

    try {
      const response = await fetch(
        "/api/platform/catalog/pricing/overrides",
        {
          method: "DELETE",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            productId,
            partnerCompanyId,
            chargeUnit,
          }),
        },
      );


      if (!response.ok) {
        throw new Error(
          await readError(
            response,
            "Unable to clear the partner override.",
          ),
        );
      }

      await refreshAfterSave(loadPricing);
      toast.success(translateUi("Partner override removed."));
    } catch (clearError) {
      const msg =
        requestErrorMessage(clearError, "Unable to clear the partner override.");
      toast.error(translateUi(msg));
    } finally {
      setBusyKey(null);
    }
  }

  if (loadingFoundation || (loadingPricing && !basePrices.length)) {
    return (
      <TabLoadingSkeleton
        type="pricing"
        title={translateUi("Commercial rates & partner pricing")}
        description={translateUi("Loading global USD rates, currency settings, and partner-specific overrides…")}
      />
    );
  }

  return (
    <section className="space-y-5">
      {!hideProductSelect && <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            <BadgeDollarSign
              className="size-4"
              aria-hidden="true"
            /><T source={"Commercial pricing"} /></div>
          <h2 className="text-2xl font-semibold tracking-tight"><T source={"Pricing workspace"} /></h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground"><T source={"Maintain versioned global USD prices, configure partner-specific overrides, and verify the effective price before bookings consume it."} /></p>
        </div>
      </div>}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/8 px-4 py-3 text-sm text-destructive"
        >
          {translateUi(String(error ?? ""))}
        </div>
      ) : null}

      {!hideProductSelect && <Card>
        <CardHeader className="border-b border-border">
          <CardTitle><T source={"Product pricing context"} /></CardTitle>
          <p className="mt-1 text-sm text-muted-foreground"><T source={"Choose the product and partner whose effective commercial price you want to inspect."} /></p>
        </CardHeader>

        <CardContent className={`grid gap-4 p-5 ${hideProductSelect ? "md:grid-cols-1" : "md:grid-cols-2"}`}>
          {!hideProductSelect ? (
            <div className="grid gap-2">
              <label
                className="text-sm font-medium"
                htmlFor="pricing-product"
              ><T source={"Product"} /></label>
              <Select
                id="pricing-product"
                value={productId}
                onChange={(event) =>
                  setProductId(event.target.value)
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {products.length === 0 ? (
                  <option value="">{translateUi("No non-archived products")}</option>
                ) : null}
                {products.map((product) => (
                  <option
                    key={product.id}
                    value={product.id}
                  >
                    {<T source={product.name} />} · {product.code}
                  </option>
                ))}
              </Select>

              {selectedProduct ? (
                <p className="text-xs text-muted-foreground">
                  {<LocalizedCode value={selectedProduct.bookingUnit} />} ·{" "}
                  {<LocalizedCode value={selectedProduct.status} />}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-2">
            <label
              className="text-sm font-medium"
              htmlFor="pricing-partner"
            ><T source={"Partner for custom pricing"} /></label>
            <SearchInput aria-label={translateUi("Search partners")} placeholder={translateUi("Search partners")} value={partnerSearch} onValueChange={setPartnerSearch} />
            <Select
              id="pricing-partner"
              value={partnerCompanyId}
              onChange={(event) =>
                setPartnerCompanyId(event.target.value)
              }
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {partners.length === 0 ? (
                <option value="">{translateUi("No commercially configurable partners")}</option>
              ) : null}
              {partners.map((partner) => (
                <option
                  key={partner.id}
                  value={partner.id}
                >
                  {partner.displayName ?? partner.legalName}
                </option>
              ))}
            </Select>
            {selectedPartner ? (
              <p className="text-xs text-muted-foreground">
                {selectedPartner.legalName}{" "}<T source={"·"} />{" "}
                {<LocalizedCode value={selectedPartner.status} />}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>}

      {!selectedProduct ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground"><T source={"Create a non-archived product before configuring commercial pricing."} /></CardContent>
        </Card>
      ) : (
        <div className={hideProductSelect ? "space-y-5" : "grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"}>
          <Card>
            <CardHeader className="border-b border-border">
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <CircleDollarSign
                    className="size-5"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <CardTitle><T source={"Global default prices"} /></CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground"><T source="Default tour prices in USD." /></p>
                </div>
              </div>
            </CardHeader>
            {!hasAnyBasePrice && (
              <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <Info className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <T source="Required: Configure the tour's default wholesale prices below. These rates apply to all bookings and partners unless a custom partner price is configured." />
                </span>
              </div>
            )}

            <CardContent className="p-0">
              <form
                id="product-pricing-form"
                ref={(node) => {
                  if (node) {
                    (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () => saveAllPricing();
                  }
                }}
                onSubmit={saveAllPricing}
                className="divide-y divide-border"
              >
                {availableUnits.map((chargeUnit) => {
                  const current = currentBaseByUnit.get(chargeUnit);
                  return (
                    <div
                      key={chargeUnit}
                      className="grid gap-3 p-4 sm:p-5 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center"
                    >
                      <div>
                        <p className="font-semibold text-sm text-foreground">
                          {<LocalizedCode value={chargeUnit} />}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          <T source={"Current:"} />{" "}
                          {current ? (
                            <span className="font-medium text-foreground">
                              <T source={"${value0} USD"} values={{ value0: current.amount }} />
                            </span>
                          ) : (
                            <span className="font-medium text-amber-600 dark:text-amber-400">
                              <T source={"Not configured"} />
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="grid gap-1.5">
                        <label
                          className="text-xs font-medium text-muted-foreground"
                          htmlFor={`base-${chargeUnit}`}
                        >
                          <T source={"USD amount"} />
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                            $
                          </span>
                          <Input
                            id={`base-${chargeUnit}`}
                            name={`amount_${chargeUnit}`}
                            inputMode="decimal"
                            pattern="^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$"
                            defaultValue={current?.amount ?? ""}
                            placeholder="0.00"
                            className="pl-7 font-semibold"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-muted/20">
                  <p className="text-xs text-muted-foreground">
                    <T source="All rates apply globally unless a partner-specific price is configured." />
                  </p>
                  {!hideProductSelect && (
                    <Button permission="tours.pricing"
                      type="submit"
                      disabled={busyKey === "pricing:all"}
                      className="gap-2 font-semibold shrink-0"
                    >
                      {busyKey === "pricing:all" ? (
                        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="size-4" aria-hidden="true" />
                      )}
                      <T source={"Save all prices"} />
                    </Button>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>

          <details
            className="group rounded-xl border border-border bg-card shadow-2xs overflow-hidden"
          >
            <summary className="flex cursor-pointer items-center justify-between p-4 text-sm font-bold text-foreground hover:bg-muted/30 select-none group-open:border-b border-border">
              <div className="flex flex-wrap items-center gap-2.5">
                <Building2 className="size-4 text-primary shrink-0" />
                <span><T source={"Partner-specific prices"} /></span>
                <span className="text-xs font-normal text-muted-foreground hidden sm:inline">
                  (<T source="Optional partner overrides" />)
                </span>
                {!hasAnyBasePrice && (
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    <T source="Default prices required" />
                  </span>
                )}
              </div>
              <ChevronDown className="size-4 text-muted-foreground transition group-open:rotate-180 shrink-0" />
            </summary>

            <div className="p-0">
              {!hasAnyBasePrice ? (
                <div className="p-6 sm:p-8 text-center space-y-3.5 bg-amber-500/5 dark:bg-amber-500/[0.02]">
                  <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shadow-xs">
                    <AlertTriangle className="size-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h4 className="text-base font-bold text-foreground">
                      <T source="Global default prices must be configured first" />
                    </h4>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      <T source="Partner-specific pricing allows you to set custom rates for contracted travel partners. Because partner rates are calculated as overrides against the tour's default wholesale prices, please configure the Global Default Prices above first." />
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const firstInput = document.querySelector<HTMLInputElement>(
                        "#product-pricing-form input[name^='amount_']",
                      );
                      firstInput?.focus();
                      firstInput?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                    className="rounded-xl border-[#d4af37]/60 text-xs font-bold text-[#8a6d1f] hover:bg-[#d4af37]/15 dark:text-[#f3d982] cursor-pointer"
                  >
                    <ArrowUp className="size-3.5 rtl:rotate-180" />
                    <span><T source="Set Global Default Prices above" /></span>
                  </Button>
                </div>
              ) : (
                <>
                  {hideProductSelect && (
                    <div className="p-4 border-b border-border bg-muted/15 space-y-2">
                      <label className="grid gap-1.5 text-xs font-semibold text-foreground" htmlFor="pricing-partner">
                        <span><T source="Partner for custom pricing" /></span>
                        <SearchInput
                          aria-label={translateUi("Search partners")}
                          placeholder={translateUi("Search partners")}
                          value={partnerSearch}
                          onValueChange={setPartnerSearch}
                          className="h-8 text-xs mb-1"
                        />
                        <Select
                          id="pricing-partner"
                          value={partnerCompanyId}
                          onChange={(event) => setPartnerCompanyId(event.target.value)}
                          className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs"
                        >
                          {!partners.length && <option value="">{translateUi("No commercially configurable partners")}</option>}
                          {partners.map((partner) => (
                            <option key={partner.id} value={partner.id}>
                              {partner.displayName ?? partner.legalName}
                            </option>
                          ))}
                        </Select>
                      </label>
                    </div>
                  )}
                  {!selectedPartner ? (
                    <div className="p-6 text-sm text-muted-foreground"><T source={"Select a partner company to configure overrides."} /></div>
                  ) : loadingPricing ? (
                    <div className="flex min-h-48 items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      /><T source={"Resolving effective pricing"} /></div>
                  ) : (
                    <div className="divide-y divide-border">
                      <input form="product-pricing-form" type="hidden" name="override_partner_id" value={partnerCompanyId} />
                      {availableUnits.map((chargeUnit) => {
                        const base =
                          currentBaseByUnit.get(chargeUnit);
                        const override =
                          currentOverrideByUnit.get(
                            chargeUnit,
                          );
                        const effectiveLine =
                          effective?.prices.find(
                            (price) =>
                              price.chargeUnit === chargeUnit,
                          ) ?? null;

                        const clearing =
                          busyKey ===
                          `clear:${chargeUnit}`;

                        return (
                          <div
                            key={chargeUnit}
                            className="grid gap-4 p-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="font-medium">
                                  {<LocalizedCode value={chargeUnit} />}
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground"><T source={"Base:"} />{" "}
                                  {base
                                    ? <T source={"${value0} USD"} values={{ value0: (base.amount) }} />
                                    : <T source={"not configured"} />}
                                </p>
                              </div>

                              {effectiveLine
                                ? sourceBadge(
                                    effectiveLine.source,
                                  )
                                : null}
                            </div>

                            {!base && (
                              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                                <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                <span>
                                  <T
                                    source="Default price for {unit} is not configured. Enter a global default price above to enable partner custom pricing for this unit."
                                    values={{ unit: translateUi(chargeUnit) }}
                                  />
                                </span>
                              </div>
                            )}

                            <div className="rounded-xl border border-border bg-muted/35 p-4">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground"><T source={"Effective price"} /></p>
                                  <p className="mt-1 text-xl font-semibold">
                                    {effectiveLine
                                      ?.effectivePrice
                                      ? <T source={"${value0}"} values={{ value0: (effectiveLine.effectivePrice.amount) }} />
                                      : <T source={"—"} />}
                                  </p>
                                </div>

                                {effectiveLine
                                  ?.configured ? (
                                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <ShieldCheck
                                      className="size-4 text-primary"
                                      aria-hidden="true"
                                    /><T source={"Configured"} /></div>
                                ) : null}
                              </div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                              <div className="grid gap-1.5">
                                <label
                                  className="text-xs font-medium text-muted-foreground"
                                  htmlFor={`override-${chargeUnit}`}
                                >
                                  <T source={"Custom partner price USD"} />
                                </label>
                                <div className="relative">
                                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                                    $
                                  </span>
                                  <Input
                                    form="product-pricing-form"
                                    id={`override-${chargeUnit}`}
                                    name={`override_${chargeUnit}`}
                                    key={`${partnerCompanyId}-${chargeUnit}-${override?.amount ?? "none"}`}
                                    inputMode="decimal"
                                    pattern="^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$"
                                    defaultValue={override?.amount ?? ""}
                                    placeholder={
                                      base
                                        ? translateUi("Base {value0}", { value0: String(base.amount) })
                                        : translateUi("Set base price first")
                                    }
                                    disabled={!base}
                                    className="pl-7 font-semibold"
                                  />
                                </div>
                              </div>

                              {override && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={clearing}
                                  onClick={() => void clearOverride(chargeUnit)}
                                  className="h-10 text-xs font-semibold gap-1.5 shrink-0 rounded-xl"
                                >
                                  {clearing ? (
                                    <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <RotateCcw className="size-3.5" aria-hidden="true" />
                                  )}
                                  <T source={"Use default"} />
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {!hideProductSelect && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-muted/20 border-t border-border">
                          <p className="text-xs text-muted-foreground">
                            <T source="All rates apply globally unless a partner-specific price is configured." />
                          </p>
                          <Button permission="tours.pricing"
                            type="submit"
                            form="product-pricing-form"
                            disabled={busyKey === "pricing:all"}
                            className="gap-2 font-semibold shrink-0"
                          >
                            {busyKey === "pricing:all" ? (
                              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Save className="size-4" aria-hidden="true" />
                            )}
                            <T source={"Save all prices"} />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
