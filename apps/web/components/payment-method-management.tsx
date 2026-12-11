"use client";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch, ApiRequestError } from "@/lib/api-fetch";
import { reportFormError } from "@/lib/form-error-feedback";
import { toast } from "@/components/ui/toast";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  CreditCard,
  DollarSign,
  Edit2,
  FileCheck,
  Hash,
  Plus,
  Wallet,
} from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";

type Method = Readonly<{
  code: string;
  name: string;
  isActive: boolean;
  forCustomerCollection: boolean;
  forPartnerPayment: boolean;
  forPartnerPayout: boolean;
  requiresReference: boolean;
  requiresReceipt: boolean;
  updatedAt?: string | null | undefined;
}>;

const blank: Method = {
  code: "",
  name: "",
  isActive: true,
  forCustomerCollection: true,
  forPartnerPayment: false,
  forPartnerPayout: false,
  requiresReference: false,
  requiresReceipt: false,
};

const data = readApiData;

function getMethodIcon(code: string) {
  const upper = code.toUpperCase();
  if (upper.includes("CARD") || upper.includes("STRIPE") || upper.includes("VISA")) {
    return CreditCard;
  }
  if (upper.includes("BANK") || upper.includes("WIRE") || upper.includes("TRANSFER")) {
    return Building2;
  }
  if (upper.includes("CASH")) {
    return DollarSign;
  }
  return Wallet;
}

type ToggleKey =
  | "isActive"
  | "forCustomerCollection"
  | "forPartnerPayment"
  | "forPartnerPayout"
  | "requiresReference"
  | "requiresReceipt";

const fieldLabels = {
  name: "Display Name *",
  isActive: "Active & Selectable",
  forCustomerCollection: "Customer Guest Collections",
  forPartnerPayment: "Partner Ledger Payments",
  forPartnerPayout: "Partner Ledger Payouts",
  requiresReference: "Require Reference Number (e.g. Bank Wire / Receipt ID)",
  requiresReceipt: "Require Document Attachment / Receipt Upload",
} as const;
type ConflictField = keyof typeof fieldLabels;
type FieldConflict = { field: ConflictField; serverValue: string | boolean; draftValue: string | boolean };

export function PaymentMethodManagement() {
  const translateUi = useT();
  const [methods, setMethods] = useState<readonly Method[]>([]);
  const [form, setForm] = useState<Method>(blank);
  const [auditReason, setAuditReason] = useState("");
  const [serverRequiresReason, setServerRequiresReason] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [conflictMethod, setConflictMethod] = useState<Method | null>(null);
  const [baseSnapshot, setBaseSnapshot] = useState<Method | null>(null);
  const [unresolvedConflicts, setUnresolvedConflicts] = useState<FieldConflict[]>([]);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isWeakening = Boolean(
    baseSnapshot &&
      ((baseSnapshot.requiresReceipt && !form.requiresReceipt) ||
        (baseSnapshot.requiresReference && !form.requiresReference))
  );

  const isBankMethod = Boolean(
    form.code.includes("BANK") ||
      form.code.includes("WIRE") ||
      form.code.includes("TRANSFER") ||
      form.name.toUpperCase().includes("BANK") ||
      form.name.toUpperCase().includes("TRANSFER")
  );

  const isBankWithoutEvidence = Boolean(!isEditing && isBankMethod && (!form.requiresReceipt || !form.requiresReference));
  const requiresAuditReason = isWeakening || isBankWithoutEvidence || serverRequiresReason;

  async function load() {
    setLoading(true);
    try {
      const rows = await fetch("/api/platform/finance/payment-methods", {
        cache: "no-store",
      }).then(data<readonly Method[]>);
      setMethods(rows);
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to load payment methods.");
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function resolveField(field: ConflictField) {
    setUnresolvedConflicts((prev) => prev.filter((c) => c.field !== field));
  }

  function openCreate() {
    setForm(blank);
    setBaseSnapshot(null);
    setUnresolvedConflicts([]);
    setConflictMethod(null);
    setAuditReason("");
    setServerRequiresReason(false);
    setIsEditing(false);
    setError(null);
    setModalOpen(true);
  }

  function openEdit(method: Method) {
    setForm({ ...method });
    setBaseSnapshot({ ...method });
    setUnresolvedConflicts([]);
    setConflictMethod(null);
    setAuditReason("");
    setServerRequiresReason(false);
    setIsEditing(true);
    setError(null);
    setModalOpen(true);
  }

  function toggle(field: ToggleKey) {
    resolveField(field);
    if (field === "requiresReference" || field === "requiresReceipt") setServerRequiresReason(false);
    setForm((current) => ({
      ...current,
      [field]: !current[field],
    }));
  }

  async function save() {
    if (requiresAuditReason && auditReason.trim().length < 10) {
      reportFormError({ error: "Please provide an audit justification of at least 10 characters.", translate: translateUi,
        title: "Payment Method Error", targetSelector: "#payment-method-audit-reason" });
      return;
    }
    setBusy(true);
    setError(null);

    try {
      if (isEditing) {
        await fetch(
          `/api/platform/finance/payment-methods/${encodeURIComponent(form.code)}`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: form.name.trim(),
              isActive: form.isActive,
              forCustomerCollection: form.forCustomerCollection,
              forPartnerPayment: form.forPartnerPayment,
              forPartnerPayout: form.forPartnerPayout,
              requiresReference: form.requiresReference,
              requiresReceipt: form.requiresReceipt,
              expectedUpdatedAt: form.updatedAt ?? null,
              auditReason: auditReason.trim() || undefined,
            }),
          }
        ).then(data<unknown>);
        toast.success(translateUi("Payment method {code} updated.", { code: form.code }));
      } else {
        await fetch(`/api/platform/finance/payment-methods/${encodeURIComponent(form.code.trim().toUpperCase())}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: form.name.trim(),
            isActive: form.isActive,
            forCustomerCollection: form.forCustomerCollection,
            forPartnerPayment: form.forPartnerPayment,
            forPartnerPayout: form.forPartnerPayout,
            requiresReference: form.requiresReference,
            requiresReceipt: form.requiresReceipt,
            auditReason: auditReason.trim() || undefined,
          }),
        }).then(data<unknown>);
        toast.success(translateUi("Payment method {code} created.", { code: form.code }));
      }

      setConflictMethod(null);
      setUnresolvedConflicts([]);
      setModalOpen(false);
      await load();
    } catch (cause) {
      const isVersionConflict = cause instanceof ApiRequestError && cause.code === "PAYMENT_METHOD_VERSION_CONFLICT";
      const needsReason = cause instanceof ApiRequestError && cause.code === "PAYMENT_METHOD_AUDIT_REASON_REQUIRED";
      if (needsReason) setServerRequiresReason(true);
      reportFormError({
        error: cause,
        translate: translateUi,
        title: "Payment Method Error",
        targetSelector: needsReason ? "#payment-method-audit-reason" : null,
        fieldRules: [
          { pattern: /code/i, selector: "#payment-method-code" },
          { pattern: /name/i, selector: "#payment-method-name" },
        ],
        fallbackMessage: "Unable to save payment method.",
      });

      if (isEditing && isVersionConflict) {
        try {
          const rows = await fetch("/api/platform/finance/payment-methods", {
            cache: "no-store",
          }).then(data<readonly Method[]>);
          setMethods(rows);
          const latest = rows.find((m) => m.code === form.code);
          if (latest && baseSnapshot) {
            setConflictMethod(latest);
            const newConflicts: FieldConflict[] = [];
            const nextForm = { ...form, updatedAt: latest.updatedAt };
            for (const field of Object.keys(fieldLabels) as ConflictField[]) {
              const baseValue = baseSnapshot[field];
              const draftValue = form[field];
              const serverValue = latest[field];
              if (draftValue === baseValue) Object.assign(nextForm, { [field]: serverValue });
              else if (serverValue !== baseValue && serverValue !== draftValue) newConflicts.push({ field, serverValue, draftValue });
            }

            setForm(nextForm);
            setBaseSnapshot(latest);
            setServerRequiresReason(false);
            setUnresolvedConflicts(newConflicts);
          }
        } catch {
          // ignore background reload failure
        }
      } else {
        setConflictMethod(null);
        setUnresolvedConflicts([]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div>
          <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
            <CreditCard className="size-4 text-primary" />
            <span><T source="Payment & Collection Methods" /></span>
          </CardTitle>
          <CardDescription className="text-xs mt-0.5">
            <T source="Channels authorized for guest payments, partner statements, and settlement disbursements." />
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={openCreate}
            className="h-8 gap-1.5 text-xs font-semibold"
          >
            <Plus className="size-3.5" />
            <span><T source="Add Method" /></span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-1">
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{translateUi(String(error ?? ""))}</span>
            </div>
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



        {/* Clean Responsive Cards Grid */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {loading && methods.length === 0 ? (
            [1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="rounded-xl border border-border/70 bg-card p-3.5 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="size-9 rounded-xl" />
                    <div className="space-y-1">
                      <Skeleton className="h-4 w-28 rounded" />
                      <Skeleton className="h-3 w-16 rounded" />
                    </div>
                  </div>
                  <Skeleton className="h-5 w-14 rounded-full" />
                </div>
                <div className="flex gap-1 pt-1">
                  <Skeleton className="h-4 w-16 rounded" />
                  <Skeleton className="h-4 w-20 rounded" />
                </div>
                <div className="border-t border-border/50 pt-2 flex items-center justify-between">
                  <Skeleton className="h-3 w-20 rounded" />
                  <Skeleton className="h-6 w-14 rounded" />
                </div>
              </div>
            ))
          ) : methods.length === 0 ? (
            <div className="col-span-full py-12 text-center text-xs text-muted-foreground">
              <T source="No payment methods configured yet." />
            </div>
          ) : (
            methods.map((method) => {
              const MethodIcon = getMethodIcon(method.code);
              return (
                <div
                  key={method.code}
                  className="rounded-xl border border-border/70 bg-card p-3.5 flex flex-col justify-between gap-3 hover:border-border transition-colors shadow-2xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                          <MethodIcon className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-foreground truncate">
                            {<T source={method.name} />}
                          </p>
                          <p className="font-mono text-[10px] text-muted-foreground truncate">
                            {method.code}
                          </p>
                        </div>
                      </div>
                      <Badge
                        variant={method.isActive ? "default" : "secondary"}
                        className="text-[9px] px-1.5 py-0 font-mono shrink-0"
                      >
                        {method.isActive ? <T source="Active" /> : <T source="Inactive" />}
                      </Badge>
                    </div>

                    {/* Channel Badges */}
                    <div className="flex flex-wrap gap-1 pt-1">
                      {method.forCustomerCollection && (
                        <Badge
                          variant="outline"
                          className="text-[9px] border-blue-500/30 text-blue-600 dark:text-blue-400 bg-blue-500/5 px-1.5 py-0"
                        >
                          <T source="Collection" />
                        </Badge>
                      )}
                      {method.forPartnerPayment && (
                        <Badge
                          variant="outline"
                          className="text-[9px] border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 px-1.5 py-0"
                        >
                          <T source="B2B Ledger" />
                        </Badge>
                      )}
                      {method.forPartnerPayout && (
                        <Badge
                          variant="outline"
                          className="text-[9px] border-purple-500/30 text-purple-600 dark:text-purple-400 bg-purple-500/5 px-1.5 py-0"
                        >
                          <T source="Payout" />
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Requirements & Action Footer */}
                  <div className="border-t border-border/50 pt-2 flex items-center justify-between text-[10px] text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      {method.requiresReference && (
                        <span className="flex items-center gap-0.5 text-foreground/80">
                          <Hash className="size-2.5" /><T source={"Ref"} /></span>
                      )}
                      {method.requiresReceipt && (
                        <span className="flex items-center gap-0.5 text-foreground/80">
                          <FileCheck className="size-2.5" /><T source={"Receipt"} /></span>
                      )}
                      {!method.requiresReference && !method.requiresReceipt && (
                        <span><T source={"Standard"} /></span>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(method)}
                      className="h-7 text-xs px-2 gap-1"
                    >
                      <Edit2 className="size-3 text-muted-foreground" />
                      <span><T source="Configure" /></span>
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </CardContent>

      {/* Modern Modal: Create / Configure Payment Method */}
      <DialogRoot open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="size-4 text-primary" />
              <span>
                {isEditing ? (
                  <T source="Configure {name}" values={{ name: form.name }} />
                ) : (
                  <T source="Add Payment Method" />
                )}
              </span>
            </DialogTitle>
          </DialogHeader>

          <DialogBody className="space-y-3.5 text-xs">
            {conflictMethod && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <T source="Concurrent Update Notice" />
                </div>
                <p>
                  <T source="Another user modified this payment method. Your active draft changes are preserved. Resolve conflicting fields below before saving." />
                </p>
                {unresolvedConflicts.map((c) => (
                  <div key={c.field} className="border-t border-amber-500/30 pt-2 space-y-1.5 text-[11px]">
                    <div className="font-semibold text-amber-900 dark:text-amber-200">
                      <T source="Conflicting Field: {field}" values={{ field: translateUi(fieldLabels[c.field]) }} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p><T source="Server value:" /> <strong>{typeof c.serverValue === "boolean" ? translateUi(c.serverValue ? "Enabled" : "Disabled") : c.serverValue}</strong></p>
                        <p><T source="Your draft value:" /> <strong>{typeof c.draftValue === "boolean" ? translateUi(c.draftValue ? "Enabled" : "Disabled") : c.draftValue}</strong></p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] px-2"
                          onClick={() => {
                            setForm((cur) => ({ ...cur, [c.field]: c.serverValue }));
                            resolveField(c.field);
                          }}
                        >
                          <T source="Use server value" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] px-2"
                          onClick={() => {
                            resolveField(c.field);
                          }}
                        >
                          <T source="Keep my value" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="payment-method-code" className="font-semibold text-foreground">
                  <T source="Method Code *" />
                </label>
                <Input
                  id="payment-method-code"
                  value={form.code}
                  onChange={(e) => {
                    const code = e.target.value.toUpperCase().replace(/\s+/g, "_");
                    const isBank = code.includes("BANK") || code.includes("WIRE") || code.includes("TRANSFER");
                    const isDigital = code.includes("CARD") || code.includes("STRIPE") || code.includes("VISA");
                    setForm((cur) => ({
                      ...cur,
                      code,
                      ...(!isEditing && isBank ? { requiresReference: true, requiresReceipt: true } : {}),
                      ...(!isEditing && isDigital ? { requiresReference: true, requiresReceipt: false } : {}),
                    }));
                  }}
                  placeholder={translateUi("e.g. CASH_USD")}
                  maxLength={50}
                  disabled={busy || isEditing}
                  className="font-mono text-xs h-9 uppercase"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="payment-method-name" className="font-semibold text-foreground">
                  <T source="Display Name *" />
                </label>
                <Input
                  id="payment-method-name"
                  value={form.name}
                  onChange={(e) => {
                    resolveField("name");
                    setForm((cur) => ({ ...cur, name: e.target.value }));
                  }}
                  placeholder={translateUi("e.g. Cash in USD")}
                  maxLength={100}
                  disabled={busy}
                  className="text-xs h-9"
                />
              </div>
            </div>

            {/* Channel Toggles */}
            <div className="space-y-2 border-t border-border/60 pt-3">
              <span className="font-semibold text-foreground block">
                <T source="Permitted Transaction Channels:" />
              </span>
              <div className="grid gap-2">
                {[
                  {
                    key: "isActive",
                    label: "Active & Selectable",
                  },
                  {
                    key: "forCustomerCollection",
                    label: "Customer Guest Collections",
                  },
                  {
                    key: "forPartnerPayment",
                    label: "Partner Ledger Payments",
                  },
                  {
                    key: "forPartnerPayout",
                    label: "Partner Ledger Payouts",
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-border/70 p-2.5 hover:bg-muted/30 cursor-pointer"
                  >
                    <span className="font-medium text-foreground">{<T source={item.label} />}</span>
                    <input
                      type="checkbox"
                      checked={form[item.key as ToggleKey]}
                      disabled={busy}
                      onChange={() => toggle(item.key as ToggleKey)}
                      className="rounded border-input text-primary size-4"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Audit Requirements */}
            <div className="space-y-2 border-t border-border/60 pt-3">
              <span className="font-semibold text-foreground block">
                <T source="Compliance Verification:" />
              </span>
              <div className="grid gap-2">
                {[
                  {
                    key: "requiresReference",
                    label: "Require Reference Number (e.g. Bank Wire / Receipt ID)",
                  },
                  {
                    key: "requiresReceipt",
                    label: "Require Document Attachment / Receipt Upload",
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-border/70 p-2.5 hover:bg-muted/30 cursor-pointer"
                  >
                    <span className="font-medium text-foreground">{<T source={item.label} />}</span>
                    <input
                      type="checkbox"
                      checked={form[item.key as ToggleKey]}
                      disabled={busy}
                      onChange={() => toggle(item.key as ToggleKey)}
                      className="rounded border-input text-primary size-4"
                    />
                  </label>
                ))}
              </div>
            </div>

            {requiresAuditReason && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <T source="Audit Justification Required" />
                </div>
                <p>
                  <T source="Disabling verification requirements for bank transfer payments weakens audit protection. Provide a documented reason for this exception." />
                </p>
                <Input
                  id="payment-method-audit-reason"
                  aria-label={translateUi("Audit Justification Required")}
                  value={auditReason}
                  onChange={(e) => setAuditReason(e.target.value)}
                  placeholder={translateUi("Explain reason for removing receipt/reference verification...")}
                  className="mt-1 text-xs bg-background/80"
                  disabled={busy}
                />
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="sm" className="text-xs">
                <T source="Cancel" />
              </Button>
            </DialogClose>
            <Button
              type="button"
              size="sm"
              disabled={
                busy ||
                unresolvedConflicts.length > 0 ||
                !/^[A-Z][A-Z0-9_]{1,49}$/.test(form.code) ||
                form.name.trim().length < 2 ||
                (requiresAuditReason && auditReason.trim().length < 10)
              }
              onClick={() => void save()}
              className="text-xs font-semibold"
            >
              {busy ? (
                <T source="Saving..." />
              ) : isEditing ? (
                <T source="Save Changes" />
              ) : (
                <T source="Create Method" />
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </Card>
  );
}
