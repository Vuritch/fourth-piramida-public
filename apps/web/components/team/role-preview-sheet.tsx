"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  CheckCheck,
  Copy,
  Eye,
  Info,
  KeyRound,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";

import { useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PermissionDefinition } from "@fourth-piramida/access";
import { cn } from "@/lib/utils";

import {
  permissionActionBadge,
  permissionDescription,
} from "./permission-picker";
import type { Role } from "./types";

export function RolePreviewSheet({
  role,
  catalog,
  busy,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onViewMembers,
}: Readonly<{
  role: Role | null;
  catalog: readonly PermissionDefinition[];
  busy: boolean;
  onClose: () => void;
  onEdit: (role: Role) => void;
  onDuplicate: (role: Role) => void;
  onDelete: (role: Role) => void;
  onViewMembers: (role: Role) => void;
}>) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [activeGroup, setActiveGroup] = useState<string>("");
  const groupRefs = useRef(new Map<string, HTMLElement>());
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const members = role?._count?.users ?? 0;
  const invitations = role?._count?.invitations ?? 0;
  const deleteBlocked = members > 0 || invitations > 0;

  const rolePermissionSet = useMemo(
    () => new Set(role?.permissions ?? []),
    [role?.permissions],
  );

  const groups = useMemo(() => {
    if (!role) return [];
    const byGroup = new Map<string, PermissionDefinition[]>();
    for (const permission of catalog) {
      if (rolePermissionSet.has(permission.key)) {
        const list = byGroup.get(permission.group) ?? [];
        list.push(permission);
        byGroup.set(permission.group, list);
      }
    }
    return [...byGroup.entries()].map(([name, definitions]) => ({
      name,
      definitions,
      count: definitions.length,
    }));
  }, [catalog, role, rolePermissionSet]);

  const query = search.trim().toLocaleLowerCase();
  const filteredGroups = useMemo(() => {
    return groups
      .map((g) => ({
        ...g,
        definitions: g.definitions.filter((p) => {
          if (!query) return true;
          return `${g.name} ${p.label} ${p.key}`
            .toLocaleLowerCase()
            .includes(query);
        }),
      }))
      .filter((g) => g.definitions.length > 0);
  }, [groups, query]);

  useEffect(() => {
    if (
      filteredGroups.length > 0 &&
      (!activeGroup || !filteredGroups.some((g) => g.name === activeGroup))
    ) {
      setActiveGroup(filteredGroups[0]?.name ?? "");
    }
  }, [activeGroup, filteredGroups]);

  function scrollToGroup(groupName: string) {
    setActiveGroup(groupName);
    const target = groupRefs.current.get(groupName);
    const container = rightPaneRef.current;
    if (!target || !container) {
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const targetTop = target.offsetTop - container.offsetTop;
    container.scrollTo({
      top: Math.max(0, targetTop - 6),
      behavior:
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
    });
  }

  if (!role) return null;

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-4xl max-h-[min(90vh,calc(100dvh-2rem))] flex flex-col p-0">
        <DialogHeader className="pb-3.5">
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              <Eye className="size-3" aria-hidden="true" />
              <span>{t("Role Access Preview")}</span>
            </span>
            <Badge
              variant={
                role.bookingScope === "ASSIGNED" ? "warning" : "secondary"
              }
              className="gap-1 font-medium text-xs"
            >
              {role.bookingScope === "ASSIGNED" ? (
                <Users className="size-3" aria-hidden="true" />
              ) : (
                <CalendarDays className="size-3" aria-hidden="true" />
              )}
              {role.bookingScope === "ASSIGNED"
                ? t("Assigned bookings only")
                : t("All workspace bookings")}
            </Badge>
          </div>
          <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
            {role.name}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-relaxed mt-0.5">
            {role.description ||
              t("Pre-configured access role for team members.")}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4 px-5 py-4 min-h-0 flex-1 overflow-y-auto">
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Users className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-base font-bold tabular-nums leading-tight text-foreground">
                  {members}
                </p>
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {t("Assigned members")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-base font-bold tabular-nums leading-tight text-foreground">
                  {role.permissions.length}
                </p>
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {t("Granted capabilities")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <KeyRound className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-base font-bold tabular-nums leading-tight text-foreground">
                  <code>v{role.version ?? 1}</code>
                </p>
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {t("Configuration version")}
                </p>
              </div>
            </div>
          </div>

          {/* Search Toolbar */}
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <SearchInput
                  aria-label={t("Search role capabilities")}
                  className="h-9.5 pe-9 ps-9 text-xs rounded-xl"
                  placeholder={t("Filter permissions granted in this role...")}
                  value={search}
                  onValueChange={setSearch}
                />
                {search ? (
                  <button
                    type="button"
                    aria-label={t("Clear search")}
                    onClick={() => setSearch("")}
                    className="absolute end-2 top-1.5 grid size-6.5 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-foreground shrink-0">
                <CheckCheck
                  className="size-3.5 text-primary"
                  aria-hidden="true"
                />
                {t("{count} permissions granted", {
                  count: role.permissions.length,
                })}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground/80 me-1">
                {t("Permission Types:")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/20 px-2 py-0.5 font-medium text-foreground">
                <Eye className="size-3 text-sky-500" aria-hidden="true" />
                {t("Read / View")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/20 px-2 py-0.5 font-medium text-foreground">
                <Check className="size-3 text-emerald-500" aria-hidden="true" />
                {t("Create & Edit")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/20 px-2 py-0.5 font-medium text-foreground">
                <ShieldCheck
                  className="size-3 text-amber-500"
                  aria-hidden="true"
                />
                {t("Approve & Sign-off")}
              </span>
            </div>
          </div>

          {/* Dual Column Layout: Left Category List, Right Permission Cards */}
          {groups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
              {t("This role has no permissions configured.")}
            </div>
          ) : (
            <div className="grid gap-3.5 lg:grid-cols-[13.5rem_minmax(0,1fr)] items-start">
              {/* Left Column: Category Navigation */}
              <nav
                aria-label={t("Role permission groups")}
                className="h-[46vh] min-h-[300px] max-h-[480px] overflow-y-auto overscroll-contain rounded-xl border border-border/70 bg-muted/20 p-2 [scrollbar-width:thin] focus-visible:outline-none"
              >
                <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:overflow-visible lg:pb-0">
                  {groups.map((g) => {
                    const hasMatches = filteredGroups.some(
                      (fg) => fg.name === g.name,
                    );
                    const isActive =
                      (activeGroup || filteredGroups[0]?.name) === g.name;
                    return (
                      <button
                        key={g.name}
                        type="button"
                        disabled={!hasMatches}
                        onClick={() => scrollToGroup(g.name)}
                        className={cn(
                          "flex min-h-9 shrink-0 items-center justify-between gap-2.5 rounded-lg border px-2.5 py-1.5 text-start text-xs font-medium transition-all lg:w-full cursor-pointer select-none",
                          hasMatches
                            ? isActive
                              ? "border-primary/50 bg-primary/10 text-primary font-semibold shadow-2xs dark:bg-primary/20"
                              : "border-transparent text-foreground/90 hover:border-border hover:bg-card hover:text-foreground"
                            : "border-transparent text-muted-foreground/40 cursor-not-allowed",
                        )}
                      >
                        <span className="whitespace-nowrap truncate lg:whitespace-normal">
                          {t(g.name)}
                        </span>
                        <span className="rounded-md bg-primary/10 text-primary px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0">
                          {g.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </nav>

              {/* Right Column: Permission Cards */}
              <div
                ref={rightPaneRef}
                className="h-[46vh] min-h-[300px] max-h-[480px] overflow-y-auto overscroll-contain rounded-xl border border-border/70 bg-card/40 p-3 pr-2 [scrollbar-width:thin] space-y-4 focus-visible:outline-none"
              >
                {filteredGroups.map((g) => (
                  <fieldset
                    key={g.name}
                    ref={(node) => {
                      if (node) groupRefs.current.set(g.name, node);
                      else groupRefs.current.delete(g.name);
                    }}
                    className="scroll-mt-3 rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <legend className="px-1 text-sm font-semibold text-foreground">
                        {t(g.name)}
                      </legend>
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        {t("{count} granted", { count: g.definitions.length })}
                      </Badge>
                    </div>

                    <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      {g.definitions.map((permission) => {
                        const badgeInfo = permissionActionBadge(
                          permission.key,
                          t,
                        );
                        const desc = permissionDescription(permission.key, t);
                        return (
                          <div
                            key={permission.key}
                            className="flex min-w-0 items-start gap-2.5 rounded-xl border border-border/60 bg-muted/15 p-2.5 transition-colors select-none"
                          >
                            <input
                              type="checkbox"
                              checked
                              disabled
                              readOnly
                              className="mt-0.5 size-4 shrink-0 accent-primary cursor-not-allowed opacity-80"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-foreground text-xs leading-4">
                                  {t(permission.label)}
                                </span>
                                <Badge
                                  variant={badgeInfo.tone}
                                  className="text-[10px] px-1.5 py-0 font-medium"
                                >
                                  {badgeInfo.label}
                                </Badge>
                              </div>
                              <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
                                {desc}
                              </p>
                              {permission.requires.length > 0 ? (
                                <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-muted-foreground/80">
                                  <Info
                                    className="size-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                  {t("Requires")}:{" "}
                                  {permission.requires
                                    .map((key) => {
                                      const req = catalog.find(
                                        (c) => c.key === key,
                                      );
                                      return req ? t(req.label) : key;
                                    })
                                    .join(", ")}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}

                {filteredGroups.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                    <Search
                      className="mx-auto size-5 text-muted-foreground/60 mb-2"
                      aria-hidden="true"
                    />
                    <p className="font-semibold">
                      {t("No permissions match your search.")}
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-2 h-7 text-xs"
                      onClick={() => setSearch("")}
                    >
                      {t("Clear search")}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </DialogBody>

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-muted/20 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8.5 gap-1.5 rounded-xl border-border/80 bg-background text-xs font-semibold shadow-2xs hover:border-primary/50 hover:bg-primary/5 cursor-pointer"
              disabled={busy}
              onClick={() => onEdit(role)}
            >
              <Pencil className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("Edit role")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8.5 gap-1.5 rounded-xl border-border/80 bg-background text-xs font-semibold shadow-2xs hover:border-primary/50 hover:bg-primary/5 cursor-pointer"
              disabled={busy}
              onClick={() => onDuplicate(role)}
            >
              <Copy className="size-3.5 text-primary" aria-hidden="true" />
              <span>{t("Duplicate")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8.5 gap-1.5 rounded-xl text-xs font-medium text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
              disabled={busy || deleteBlocked}
              title={
                deleteBlocked
                  ? t(
                      "Reassign members and cancel pending invitations first.",
                    )
                  : undefined
              }
              onClick={() => onDelete(role)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>{t("Delete")}</span>
            </Button>
          </div>

          <div className="flex items-center gap-2">
            {members > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8.5 gap-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                onClick={() => onViewMembers(role)}
              >
                <Users className="size-3.5" aria-hidden="true" />
                <span>{t("View members")}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              className="h-8.5 rounded-xl px-4 text-xs font-semibold cursor-pointer"
              onClick={onClose}
            >
              {t("Close preview")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
