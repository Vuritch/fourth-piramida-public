"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCheck,
  Eye,
  Info,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type { BookingScope, PermissionDefinition } from "@fourth-piramida/access";

import { useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Group = {
  name: string;
  definitions: readonly PermissionDefinition[];
  selected: number;
  total: number;
};

export function permissionDescription(key: string, t: (s: string) => string): string {
  switch (key) {
    case "overview.view": return t("View executive dashboard and summary KPI metrics");
    case "bookings.view": return t("Browse booking reservations list and guest records");
    case "bookings.create": return t("Create new reservations and draft price quotes");
    case "bookings.edit": return t("Modify guest details, dates, and booking notes");
    case "bookings.submit": return t("Submit finalized bookings for operational confirmation");
    case "bookings.cancel": return t("Cancel bookings and calculate refund policies");
    case "bookings.documents": return t("Download vouchers and attach passenger travel files");
    case "bookings.export": return t("Export reservation lists to Excel and CSV spreadsheets");
    case "bookings.messages": return t("Send and receive operational chat messages with partners");
    case "bookings.identities": return t("Verify sensitive passenger passport and ID documents");
    case "bookings.approve": return t("Accept or reject incoming partner booking requests");
    case "bookings.complete": return t("Mark completed tours and finalize operations");
    case "bookings.correct": return t("Apply admin-level corrections to historical bookings");
    case "bookings.review_documents": return t("Review and verify uploaded customer documents");
    case "bookings.exceptions": return t("Process customer cancellations and operational exceptions");
    case "approvals.view": return t("View pending booking and partner approval requests");
    case "approvals.approve": return t("Authorize or decline operational approval requests");
    case "pickups.view": return t("View hotel pickup schedules and transfer manifests");
    case "pickups.edit": return t("Arrange pickup times and guest instructions in bookings");
    case "readiness.view": return t("Monitor tour time slot readiness dashboard and missing items");
    case "readiness.edit": return t("Update readiness requirements and resolve checklist items");
    case "tours.view": return t("Browse tour catalog itineraries and package details");
    case "tours.create": return t("Build and register new tour packages and itineraries");
    case "tours.edit": return t("Edit tour descriptions, itineraries, and inclusions");
    case "tours.pricing": return t("Configure rate sheets, seasonal markups, and passenger pricing");
    case "tours.availability": return t("Set tour time slot calendars, capacities, and stop-sells");
    case "tours.publish": return t("Publish or unpublish tours on the public catalog");
    case "tours.export": return t("Export catalog listings and product details");
    case "guides.view": return t("View certified tour guides directory and assignments");
    case "guides.create": return t("Onboard and register new tour guides");
    case "guides.edit": return t("Edit guide languages, credentials, and tour schedules");
    case "tags.view": return t("View operational booking categorization tags");
    case "tags.edit": return t("Manage booking workflow tags and categorization labels");
    case "partners.view": return t("View partner agency directory and company profiles");
    case "partners.create": return t("Register and onboard new partner travel agencies");
    case "partners.edit": return t("Update partner agency profiles and business settings");
    case "partners.approve": return t("Authorize, activate, or suspend partner agency accounts");
    case "partners.export": return t("Export partner agency directories to spreadsheet");
    case "partner_groups.view": return t("View partner agency tiers and grouping clusters");
    case "partner_groups.create": return t("Create new agency tiers and commission groups");
    case "partner_groups.edit": return t("Manage agency tier settings and group allocations");
    case "partner_groups.export": return t("Export partner tier assignments and configurations");
    case "finance.view": return t("View company financial ledger and transaction histories");
    case "finance.record": return t("Record incoming bank transfers and manual payments");
    case "finance.adjust": return t("Apply billing fee adjustments, debits, and credits");
    case "finance.reverse": return t("Reverse mistaken transactions or disputed charges");
    case "finance.export": return t("Export financial ledgers and tax accounting reports");
    case "collections.view": return t("View tour collection balances and pending cash dues");
    case "collections.record": return t("Record cash and card amounts collected during tours");
    case "collections.receipts": return t("Generate and print passenger collection receipts");
    case "collections.reverse": return t("Void or reverse incorrect collection records");
    case "collections.convert": return t("Perform FX currency conversions on foreign currency collections");
    case "wallet.view": return t("View digital wallet balances, deposits, and payouts");
    case "wallet.topup": return t("Initiate wallet deposits and balance funding");
    case "wallet.payout": return t("Request withdrawal payouts to verified bank accounts");
    case "wallet.destinations": return t("Manage verified bank account payout destinations");
    case "wallet.approve": return t("Authorize high-value wallet payouts and withdrawals");
    case "wallet.release": return t("Release and execute approved wallet bank payouts");
    case "wallet.reverse": return t("Reverse disputed or failed wallet fund transfers");
    case "wallet.configure": return t("Configure wallet funding methods and limits");
    case "statements.view": return t("View monthly partner billing and settlement statements");
    case "statements.respond": return t("Review and respond to monthly billing statements");
    case "statements.export": return t("Export billing statements as PDF invoices and spreadsheets");
    case "statements.prepare": return t("Draft and compile monthly settlement statements");
    case "statements.issue": return t("Finalize and officially issue billing statements");
    case "statements.resolve": return t("Reconcile statement disputes and record settlement payments");
    case "disputes.view": return t("View open customer and partner dispute claims");
    case "disputes.create": return t("Open new dispute cases and submit initial claim details");
    case "disputes.edit": return t("Update dispute evidence, notes, and correspondence");
    case "disputes.resolve": return t("Issue final decisions, settlements, or dismissals on disputes");
    case "reports.view": return t("View operational performance and booking analytics");
    case "reports.export": return t("Export booking volume and performance data to CSV");
    case "financial_reports.view": return t("View revenue, margin, and profitability financial reports");
    case "financial_reports.export": return t("Export gross revenue and tax spreadsheets");
    case "audit.view": return t("View system security audit trail and change logs");
    case "audit.export": return t("Export compliance audit logs and access histories");
    case "email.view": return t("View system email delivery logs and notification status");
    case "email.edit": return t("Resend failed emails and configure delivery routing");
    case "settings.view": return t("View company workspace profile and business details");
    case "settings.edit": return t("Update company workspace settings, address, and contacts");
    case "financial_settings.view": return t("View platform currency rates and payment settings");
    case "financial_settings.edit": return t("Manage live FX conversion rates and payment gateways");
    case "languages.view": return t("View platform interface languages and translation progress");
    case "languages.edit": return t("Edit UI translations and localized content strings");
    case "languages.publish": return t("Publish updated translation packages to live platform");
    case "languages.export": return t("Export translation catalogs for external translators");
    case "operations.view": return t("Monitor background system job queues and workers");
    case "operations.edit": return t("Manage system background tasks and retry failed jobs");
    default: return t("Access and manage this resource");
  }
}

export function permissionActionBadge(key: string, t: (s: string) => string): { label: string; tone: "default" | "secondary" | "outline" | "success" | "warning" | "destructive" } {
  const action = key.split(".").at(-1) ?? "";
  if (action === "view") return { label: t("Read / View"), tone: "outline" };
  if (action === "create") return { label: t("Create / Add"), tone: "success" };
  if (["edit", "correct", "amend", "respond"].includes(action)) return { label: t("Edit / Modify"), tone: "secondary" };
  if (["approve", "complete", "resolve", "decision", "issue", "prepare"].includes(action)) return { label: t("Approve & Decide"), tone: "warning" };
  if (["cancel", "reverse", "exceptions", "delete"].includes(action)) return { label: t("High Impact / Cancel"), tone: "destructive" };
  if (action === "export") return { label: t("Export Files"), tone: "outline" };
  if (action === "pricing") return { label: t("Rates & Pricing"), tone: "warning" };
  if (action === "availability") return { label: t("Schedules"), tone: "secondary" };
  if (action === "publish") return { label: t("Publish / Live"), tone: "success" };
  if (["topup", "payout", "record", "adjust", "convert"].includes(action)) return { label: t("Financial Action"), tone: "warning" };
  return { label: t("Action"), tone: "secondary" };
}

export function PermissionToolbar({
  search,
  selectedOnly,
  selectedCount,
  totalCount,
  onSearchChange,
  onSelectedOnlyChange,
  onSelectAll,
  onClearAll,
  allSelected,
}: Readonly<{
  search: string;
  selectedOnly: boolean;
  selectedCount: number;
  totalCount?: number;
  onSearchChange: (value: string) => void;
  onSelectedOnlyChange: (value: boolean) => void;
  onSelectAll?: () => void;
  onClearAll?: () => void;
  allSelected?: boolean;
}>) {
  const t = useT();

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label={t("Search permissions")}
            className="h-10 pe-9 ps-9 text-xs rounded-xl"
            placeholder={t("Search permissions")}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
          {search ? (
            <button
              type="button"
              aria-label={t("Clear permission search")}
              onClick={() => onSearchChange("")}
              className="absolute end-2 top-1.5 grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2.5 sm:justify-end flex-wrap">
          {onSelectAll ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={allSelected ? onClearAll : onSelectAll}
              className={cn(
                "h-8 gap-1.5 text-xs font-semibold rounded-lg shrink-0",
                allSelected
                  ? "text-muted-foreground hover:text-foreground"
                  : "text-primary border-primary/30 hover:bg-primary/5 shadow-2xs",
              )}
            >
              {allSelected ? (
                <>
                  <X className="size-3.5" aria-hidden="true" />
                  <span>{t("Clear all")}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{t("Select all (Full access)")}</span>
                </>
              )}
            </Button>
          ) : null}
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-foreground shrink-0">
            <CheckCheck className="size-3.5 text-primary" aria-hidden="true" />
            {typeof totalCount === "number"
              ? t("{count} of {total} selected", {
                  count: selectedCount,
                  total: totalCount,
                })
              : t("{count} selected", { count: selectedCount })}
          </span>
          <label className="inline-flex min-h-8 shrink-0 items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              className="size-4 accent-primary rounded"
              checked={selectedOnly}
              onChange={(event) =>
                onSelectedOnlyChange(event.target.checked)
              }
            />
            {t("Selected only")}
          </label>
        </div>
      </div>

      {/* Permission Category Guide for Normal Admins */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
        <span className="font-semibold text-foreground/80 me-1">{t("Permission Guide:")}</span>
        <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card px-2 py-0.5 font-medium text-foreground">
          <Eye className="size-3 text-sky-500" aria-hidden="true" />
          {t("Read / View")}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card px-2 py-0.5 font-medium text-foreground">
          <Check className="size-3 text-emerald-500" aria-hidden="true" />
          {t("Create & Edit")}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card px-2 py-0.5 font-medium text-foreground">
          <ShieldCheck className="size-3 text-amber-500" aria-hidden="true" />
          {t("Approve & Sign-off")}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card px-2 py-0.5 font-medium text-foreground">
          <AlertTriangle className="size-3 text-rose-500" aria-hidden="true" />
          {t("High Impact / Cancel")}
        </span>
      </div>
    </div>
  );
}

export function PermissionPicker({
  catalog,
  selected,
  bookingScope,
  busy,
  search,
  selectedOnly,
  onSearchChange,
  onSelectedOnlyChange,
  onToggle,
  onSetGroup,
}: Readonly<{
  catalog: readonly PermissionDefinition[];
  selected: readonly string[];
  bookingScope: BookingScope;
  busy: boolean;
  search: string;
  selectedOnly: boolean;
  onSearchChange: (value: string) => void;
  onSelectedOnlyChange: (value: boolean) => void;
  onToggle: (permission: PermissionDefinition, checked: boolean) => void;
  onSetGroup: (group: string, checked: boolean) => void;
}>) {
  const t = useT();
  const groupRefs = useRef(new Map<string, HTMLFieldSetElement>());
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const query = search.trim().toLocaleLowerCase();

  const groups = useMemo<Group[]>(() => {
    const byGroup = new Map<string, PermissionDefinition[]>();
    for (const permission of catalog) {
      const list = byGroup.get(permission.group) ?? [];
      list.push(permission);
      byGroup.set(permission.group, list);
    }
    return [...byGroup.entries()].map(([name, definitions]) => ({
      name,
      definitions,
      selected: definitions.filter((permission) => selectedSet.has(permission.key)).length,
      total: definitions.length,
    }));
  }, [catalog, selectedSet]);

  const filteredGroups = useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          definitions: group.definitions.filter((permission) => {
            if (selectedOnly && !selectedSet.has(permission.key)) return false;
            if (!query) return true;
            return `${permission.group} ${permission.label} ${permission.key}`
              .toLocaleLowerCase()
              .includes(query);
          }),
        }))
        .filter((group) => group.definitions.length > 0),
    [groups, query, selectedOnly, selectedSet],
  );

  const filteredNames = useMemo(
    () => new Set(filteredGroups.map((group) => group.name)),
    [filteredGroups],
  );

  const rightPaneRef = useRef<HTMLDivElement>(null);
  const [activeGroup, setActiveGroup] = useState<string>("");

  useEffect(() => {
    if (!activeGroup && filteredGroups.length > 0) {
      setActiveGroup(filteredGroups[0]?.name ?? "");
    }
  }, [activeGroup, filteredGroups]);

  useEffect(() => {
    const container = rightPaneRef.current;
    if (!container) return;

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const containerTop = container.scrollTop + container.offsetTop;
        let matched = "";
        for (const group of filteredGroups) {
          const el = groupRefs.current.get(group.name);
          if (el) {
            const elTop = el.offsetTop;
            if (elTop - containerTop <= 60) {
              matched = group.name;
            }
          }
        }
        if (matched) setActiveGroup(matched);
      });
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [filteredGroups]);

  function scrollToGroup(groupName: string) {
    setActiveGroup(groupName);
    const target = groupRefs.current.get(groupName);
    const container = rightPaneRef.current;
    if (!target || !container) {
      target?.scrollIntoView({
        behavior:
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        block: "start",
      });
      return;
    }
    const targetTop = target.offsetTop - container.offsetTop;
    container.scrollTo({
      top: Math.max(0, targetTop - 4),
      behavior:
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
    });
  }

  return (
    <div className="grid gap-3.5 lg:grid-cols-[14rem_minmax(0,1fr)] items-start">
      <nav
        aria-label={t("Permission groups")}
        className="h-[52vh] min-h-[380px] max-h-[580px] overflow-y-auto overscroll-contain rounded-xl border border-border/70 bg-muted/20 p-2 [scrollbar-width:thin] focus-visible:outline-none"
      >
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:overflow-visible lg:pb-0">
          {groups.map((group) => {
            const available = filteredNames.has(group.name);
            const isActive = (activeGroup || filteredGroups[0]?.name) === group.name;
            return (
              <button
                key={group.name}
                type="button"
                disabled={!available}
                onClick={() => scrollToGroup(group.name)}
                className={cn(
                  "flex min-h-9 shrink-0 items-center justify-between gap-2.5 rounded-lg border px-2.5 py-1.5 text-start text-xs font-medium transition-all lg:w-full cursor-pointer select-none",
                  available
                    ? isActive
                      ? "border-primary/50 bg-primary/10 text-primary font-semibold shadow-2xs dark:bg-primary/20"
                      : "border-transparent text-foreground/90 hover:border-border hover:bg-card hover:text-foreground"
                    : "border-transparent text-muted-foreground/40 cursor-not-allowed",
                )}
              >
                <span className="whitespace-nowrap truncate lg:whitespace-normal">
                  {t(group.name)}
                </span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0",
                    group.selected > 0
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {group.selected}/{group.total}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <div
        ref={rightPaneRef}
        className="h-[52vh] min-h-[380px] max-h-[580px] overflow-y-auto overscroll-contain rounded-xl border border-border/70 bg-card/40 p-3 pr-2 [scrollbar-width:thin] space-y-4 focus-visible:outline-none"
      >
        {filteredGroups.map((group) => {
          const allGroupDefinitions =
            groups.find((item) => item.name === group.name)?.definitions ??
            group.definitions;
          const availableDefinitions = allGroupDefinitions.filter(
            (permission) =>
              !(bookingScope === "ASSIGNED" && permission.companyWide),
          );
          const allSelected =
            availableDefinitions.length > 0 &&
            availableDefinitions.every((permission) =>
              selectedSet.has(permission.key),
            );
          return (
            <fieldset
              key={group.name}
              ref={(node) => {
                if (node) groupRefs.current.set(group.name, node);
                else groupRefs.current.delete(group.name);
              }}
              className="scroll-mt-4 rounded-xl border border-border/70 bg-card p-3.5"
            >
              <legend className="px-1 text-sm font-semibold text-foreground">
                {t(group.name)}
              </legend>
              {availableDefinitions.length > 1 ? (
                <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 rounded-lg px-2 text-[11px]"
                    disabled={busy}
                    onClick={() => onSetGroup(group.name, !allSelected)}
                  >
                    {allSelected ? t("Clear group") : t("Select all")}
                  </Button>
                </div>
              ) : null}
              <div className="mt-2 grid gap-2 xl:grid-cols-2">
                {group.definitions.map((permission) => {
                  const incompatible =
                    bookingScope === "ASSIGNED" && permission.companyWide;
                  const selectedPermission = selectedSet.has(permission.key);
                  const badgeInfo = permissionActionBadge(permission.key, t);
                  const desc = permissionDescription(permission.key, t);
                  return (
                    <label
                      key={permission.key}
                      className={cn(
                        "flex min-w-0 items-start gap-3 rounded-xl border p-3 transition-all cursor-pointer select-none",
                        selectedPermission
                          ? "border-primary/50 bg-primary/5 shadow-2xs dark:bg-primary/10"
                          : "border-border/60 bg-card/70 hover:border-border hover:bg-muted/30",
                        incompatible && "opacity-50 cursor-not-allowed bg-muted/20",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                        checked={selectedPermission}
                        disabled={busy || incompatible}
                        onChange={(event) =>
                          onToggle(permission, event.target.checked)
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground text-sm leading-5">
                            {t(permission.label)}
                          </span>
                          <Badge variant={badgeInfo.tone} className="text-[10px] px-1.5 py-0 font-medium">
                            {badgeInfo.label}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                          {desc}
                        </p>
                        {incompatible ? (
                          <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                            {t("Requires all workspace bookings")}
                          </span>
                        ) : permission.requires.length > 0 ? (
                          <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Info className="size-3 shrink-0" aria-hidden="true" />
                            {t("Requires")}:{" "}
                            {permission.requires
                              .map((key) => {
                                const required = catalog.find(
                                  (item) => item.key === key,
                                );
                                return required
                                  ? t(required.label)
                                  : key;
                              })
                              .join(", ")}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        {filteredGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-5 py-10 text-center">
            <Search
              className="mx-auto size-7 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold">
              {t("No permissions match your search.")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Try a different page or action, or turn off the selected-only filter.")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => {
                onSearchChange("");
                onSelectedOnlyChange(false);
              }}
            >
              {t("Clear filters")}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
