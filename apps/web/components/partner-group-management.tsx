"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Building2,
  ChevronRight,
  Compass,
  Copy,
  Download,
  FolderOpen,
  Info,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { Tabs } from "radix-ui";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

import { ActionMenu, ActionMenuItem, ActionMenuSeparator } from "@/components/ui/action-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { EditorDialog } from "@/components/editor-dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { NumberTicker } from "@/components/ui/number-ticker";
import { PageHeader } from "@/components/page-header";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { localizedCode } from "@/components/localized-code";

import {
  GroupAccessPreviewDialog,
  GroupActivity,
  GroupConnectTourDialog,
  GroupCopyDialog,
  GroupLinkedTours,
} from "@/components/partner-group-tools";

export type Group = {
  localizedName?: string;
  localizedDescription?: string | null;
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  partnerCount: number;
  productCount: number;
};

type SavedGroup = Omit<Group, "partnerCount" | "productCount"> &
  Partial<Pick<Group, "partnerCount" | "productCount">>;

export type Partner = {
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
};

type GroupFilter = "ACTIVE" | "ARCHIVED" | "ALL";

type GroupAction =
  | { kind: "edit" | "archive" | "restore" | "add" | "copy" | "connect"; group: Group }
  | { kind: "remove"; group: Group; partners: Partner[] }
  | { kind: "create" }
  | { kind: "preview"; group: Group; productId?: string };

type Feedback = { kind: GroupAction["kind"]; count?: number };

const read = readApiData;
function partnerName(partner: Partner) {
  return partner.displayName || partner.legalName;
}

function ChangeReason({
  value,
  onChange,
  disabled,
  optional,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  optional?: boolean;
}) {
  const t = useT();
  return (
    <div className="space-y-1.5">
      <label htmlFor="group-change-reason" className="text-xs font-semibold text-foreground">
        <T source="Change reason" />
        {optional ? (
          <span className="font-normal text-muted-foreground"> (<T source="optional" />)</span>
        ) : null}
      </label>
      <Input
        id="group-change-reason"
        aria-label={t("Change reason")}
        value={value}
        maxLength={1000}
        disabled={disabled}
        placeholder={optional ? t("Optional note") : t("At least 10 characters")}
        aria-describedby="group-reason-help"
        className="rounded-xl text-xs"
        onChange={(event) => onChange(event.target.value)}
      />
      <p id="group-reason-help" className="text-[11px] text-muted-foreground">
        <T source={optional ? "Optional note for audit history." : "Briefly explain this change (at least 10 characters)."} />
      </p>
    </div>
  );
}

function GroupFormDialog({
  group,
  onClose,
  onSaved,
}: {
  group?: Group | undefined;
  onClose: () => void;
  onSaved: (group: SavedGroup) => void;
}) {
  const t = useT();
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const dirty =
    name !== (group?.name ?? "") ||
    description !== (group?.description ?? "") ||
    Boolean(reason);
  const valid = name.trim().length >= 2;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await fetch(
        `/api/platform/partner-groups${group ? `/${group.id}` : ""}`,
        {
          method: group ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            description: description.trim() || null,
            isArchived: group?.isArchived ?? false,
            reason: reason.trim() || (group ? "Group updated" : "Group created"),
          }),
        },
      ).then((response) => read<SavedGroup>(response, "Unable to save group."));
      await completeSavedCallback(() => onSaved(saved));
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to save group."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorDialog
      compact
      title={t(group ? "Edit group" : "New partner group")}
      description={t("Give this agency list a clear name. You can add its members after saving.")}
      onClose={onClose}
      busy={busy}
      dirty={dirty}
      footer={(requestClose) => (
        <>
          <Button variant="outline" onClick={requestClose} disabled={busy}>
            <T source="Cancel" />
          </Button>
          <Button
            permission="partner_groups.edit"
            type="submit"
            form="partner-group-form"
            disabled={!valid || busy}
            className="gap-1.5"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            <T source="Save group" />
          </Button>
        </>
      )}
    >
      <form id="partner-group-form" onSubmit={save} className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t(error)}
          </p>
        )}
        <div className="space-y-1.5">
          <label htmlFor="group-name" className="text-xs font-semibold text-foreground">
            <T source="Group name" />
          </label>
          <Input
            id="group-name"
            aria-label={t("Group name")}
            value={name}
            required
            minLength={2}
            maxLength={200}
            disabled={busy}
            placeholder={t("e.g. VIP agencies or Polish partners")}
            className="rounded-xl"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="group-description" className="text-xs font-semibold text-foreground">
            <T source="Description (optional)" />
          </label>
          <textarea
            id="group-description"
            aria-label={t("Description (optional)")}
            rows={3}
            value={description}
            maxLength={1000}
            disabled={busy}
            placeholder={t("What characterizes the agencies in this segment?")}
            className="w-full resize-y rounded-xl border border-input bg-background p-3 text-sm outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50"
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <ChangeReason optional={Boolean(group)} value={reason} onChange={setReason} disabled={busy} />
      </form>
    </EditorDialog>
  );
}

function GroupStatusDialog({
  group,
  onClose,
  onSaved,
}: {
  group: Group;
  onClose: () => void;
  onSaved: (group: SavedGroup) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await fetch(`/api/platform/partner-groups/${group.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: group.name,
          description: group.description,
          isArchived: !group.isArchived,
          reason: reason.trim() || (group.isArchived ? "Group restored" : "Group archived"),
        }),
      }).then((response) => read<SavedGroup>(response, "Unable to update group status."));
      await completeSavedCallback(() => onSaved(saved));
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to update group status."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorDialog
      compact
      title={t(group.isArchived ? "Restore group" : "Archive group")}
      description={t(
        group.isArchived
          ? "Restore this group and reactivate its existing tour access rules."
          : "Archiving disables this group's tour access rules. Its members and rules are kept for later restoration.",
      )}
      onClose={onClose}
      busy={busy}
      dirty={Boolean(reason)}
      footer={(requestClose) => (
        <>
          <Button variant="outline" disabled={busy} onClick={requestClose}>
            <T source="Cancel" />
          </Button>
          <Button
            permission="partner_groups.edit"
            type="submit"
            form="group-status-form"
            variant={group.isArchived ? "default" : "destructive"}
            disabled={busy}
            className="gap-1.5"
          >
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {t(group.isArchived ? "Restore group" : "Archive group")}
          </Button>
        </>
      )}
    >
      <form id="group-status-form" onSubmit={save} className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t(error)}
          </p>
        )}
        <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 space-y-1">
          <p className="break-words text-sm font-semibold text-foreground">{group.localizedName ?? group.name}</p>
          <p className="text-xs text-muted-foreground">
            {t("{partners} members · {tours} linked tours", {
              partners: group.partnerCount,
              tours: group.productCount,
            })}
          </p>
        </div>
        {group.productCount > 0 && (
          <div
            className={cn(
              "rounded-xl border p-3.5 space-y-1.5 text-xs",
              group.isArchived
                ? "border-blue-500/30 bg-blue-500/10 text-blue-800 dark:text-blue-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
            )}
          >
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="size-4 shrink-0" />
              <span>
                {group.isArchived
                  ? t("Tours Access Re-activation Warning")
                  : t("Active Tours Access Warning")}
              </span>
            </div>
            <p className="leading-relaxed">
              {group.isArchived
                ? t(
                    "Restoring this group will immediately reactivate booking access across {count} linked tour(s) for all {members} member partner agency accounts.",
                    {
                      count: group.productCount,
                      members: group.partnerCount,
                    },
                  )
                : t(
                    "This group is currently associated with {count} tour(s). Archiving it will immediately disable tour booking access for all {members} member partner agency accounts across those tours.",
                    {
                      count: group.productCount,
                      members: group.partnerCount,
                    },
                  )}
            </p>
          </div>
        )}
        <ChangeReason optional value={reason} onChange={setReason} disabled={busy} />
      </form>
    </EditorDialog>
  );
}

function MembershipDialog({
  group,
  action,
  members,
  targets,
  onClose,
  onSaved,
}: {
  group: Group;
  action: "ADD" | "REMOVE";
  members: Partner[];
  targets?: Partner[] | undefined;
  onClose: () => void;
  onSaved: (changed: number) => void;
}) {
  const t = useT();
  const [partners, setPartners] = useState<Partner[]>(targets ?? []);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(action === "ADD");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  const availableTerm = useDebouncedValue(query);
  const availablePages = useCursorPagination(availableTerm);
  const [availablePage, setAvailablePage] = useState<{ total: number; nextCursor: string | null }>({
    total: 0,
    nextCursor: null,
  });

  useEffect(() => {
    if (action !== "ADD") return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void fetch(
      `/api/platform/partner-groups/${group.id}/members?${new URLSearchParams({
        available: "1",
        paged: "1",
        search: availableTerm,
        limit: String(availablePages.size),
        ...(availablePages.cursor ? { cursor: availablePages.cursor } : {}),
      })}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then((response) =>
        read<{ items: Partner[]; total: number; nextCursor: string | null }>(
          response,
          "Available partners could not be loaded.",
        ),
      )
      .then((rows) => {
        if (!controller.signal.aborted) {
          setPartners(rows.items);
          setAvailablePage(rows);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(
            requestErrorMessage(cause, "Available partners could not be loaded."),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [action, group.id, retry, availableTerm, availablePages.cursor, availablePages.size]);

  const visible =
    action === "ADD"
      ? partners
      : partners.filter((partner) =>
          `${partnerName(partner)} ${partner.legalName}`
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        );
  const selectedIds = action === "REMOVE" ? partners.map((partner) => partner.id) : selected;
  const allVisibleSelected =
    visible.length > 0 && visible.every((partner) => selected.includes(partner.id));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || loading || loadError || !selectedIds.length) return;
    setBusy(true);
    setError("");
    try {
      const saved = await fetch(`/api/platform/partner-groups/${group.id}/members`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          partnerIds: selectedIds,
          reason:
            reason.trim() ||
            (action === "ADD" ? "Partners added to group" : "Partners removed from group"),
        }),
      }).then((response) => read<{ changed: number }>(response, "Unable to update group members."));
      await completeSavedCallback(() => onSaved(saved.changed));
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to update group members."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorDialog
      compact={action === "REMOVE"}
      title={t(action === "ADD" ? "Add partners" : "Remove partners")}
      description={
        action === "ADD"
          ? t("Choose agencies to add to {group}. Existing members are hidden.", {
              group: group.localizedName ?? group.name,
            })
          : t(
              "Remove these agencies from {group}. Their access through other groups or individual rules remains.",
              { group: group.localizedName ?? group.name },
            )
      }
      onClose={onClose}
      busy={busy}
      dirty={Boolean(reason) || (action === "ADD" && selected.length > 0)}
      footer={(requestClose) => (
        <>
          <span className="text-xs font-medium text-muted-foreground me-auto">
            {t("{count} selected", { count: selectedIds.length })}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={busy} onClick={requestClose}>
              <T source="Cancel" />
            </Button>
            <Button
              permission="partner_groups.edit"
              type="submit"
              form="group-members-form"
              variant={action === "REMOVE" ? "destructive" : "default"}
              disabled={busy || loading || Boolean(loadError) || !selectedIds.length}
              className="gap-1.5"
            >
              {busy && <LoaderCircle className="size-4 animate-spin" />}
              {t(action === "ADD" ? "Add selected" : "Remove selected")}
            </Button>
          </div>
        </>
      )}
    >
      <form id="group-members-form" onSubmit={save} className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t(error)}
          </p>
        )}
        {action === "ADD" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label={t("Search partners")}
                placeholder={t("Search partners")}
                value={query}
                className="ps-9 rounded-xl text-xs"
                disabled={busy}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-xl text-xs font-semibold"
              disabled={busy || loading || !visible.length}
              onClick={() =>
                setSelected((current) =>
                  allVisibleSelected
                    ? current.filter((id) => !visible.some((partner) => partner.id === id))
                    : [
                        ...new Set([
                          ...current,
                          ...visible.map((partner) => partner.id),
                        ]),
                      ].slice(0, 1000),
                )
              }
            >
              {t(allVisibleSelected ? "Deselect visible" : "Select visible partners")}
            </Button>
          </div>
        )}
        {loading ? (
          <div
            className="max-h-64 overflow-y-auto rounded-xl border border-border/70 divide-y divide-border/60"
            aria-label={t("Loading partners…")}
            role="status"
          >
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-center gap-3 p-3">
                <Skeleton className="size-4 rounded shrink-0" />
                <div className="space-y-1.5 flex-1 min-w-0">
                  <Skeleton className="h-4 w-36 rounded-md" />
                  <Skeleton className="h-3 w-24 rounded-md" />
                </div>
                <Skeleton className="h-5 w-16 rounded-full shrink-0" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm"
          >
            <p className="text-destructive font-medium">{t(loadError)}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRetry((value) => value + 1)}
            >
              <T source="Retry" />
            </Button>
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto rounded-xl border border-border/70 divide-y divide-border/60">
            {visible.length ? (
              visible.map((partner) => (
                <label
                  key={partner.id}
                  className={cn(
                    "flex items-center gap-3 p-3 transition-colors",
                    action === "ADD" ? "cursor-pointer hover:bg-muted/40" : "",
                  )}
                >
                  {action === "ADD" && (
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      aria-label={t("Select {name}", { name: t(partnerName(partner)) })}
                      checked={selected.includes(partner.id)}
                      disabled={busy || (selected.length >= 1000 && !selected.includes(partner.id))}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...current, partner.id]
                            : current.filter((id) => id !== partner.id),
                        )
                      }
                    />
                  )}
                  <span className="flex size-8.5 shrink-0 items-center justify-center rounded-lg bg-primary/10 font-bold text-xs text-primary">
                    {(partner.displayName || partner.legalName).slice(0, 2).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-foreground">
                      {t(partnerName(partner))}
                    </span>
                    {partner.displayName && partner.displayName !== partner.legalName && (
                      <span className="block break-words text-xs text-muted-foreground">
                        {t(partner.legalName)}
                      </span>
                    )}
                  </span>
                  <Badge variant="outline" className="text-[10px] font-medium shrink-0">
                    {localizedCode(partner.status, t)}
                  </Badge>
                </label>
              ))
            ) : (
              <p className="p-8 text-center text-sm text-muted-foreground">
                {t(
                  query
                    ? "No partners match your search."
                    : "All available partners are already in this group.",
                )}
              </p>
            )}
          </div>
        )}
        {action === "ADD" &&
          Boolean(
            (availablePage.nextCursor ||
              availablePages.page > 1 ||
              availablePage.total > availablePages.size) &&
              partners.length > 0,
          ) && (
            <Pagination
              navigation={availablePages}
              nextCursor={availablePage.nextCursor}
              count={partners.length}
              total={availablePage.total}
              busy={loading || busy}
            />
          )}
        <ChangeReason optional value={reason} onChange={setReason} disabled={busy} />
      </form>
    </EditorDialog>
  );
}

export function PartnerGroupManagement() {
  const translateUi = useT();
  const { t, direction } = useLocalization();

  const [panel, setPanel] = useState("members");
  const [memberStatus, setMemberStatus] = useState("ALL");
  const [groups, setGroups] = useState<Group[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<GroupFilter>("ACTIVE");
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [members, setMembers] = useState<Partner[]>([]);
  const [membersGroupId, setMembersGroupId] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [memberRevision, setMemberRevision] = useState(0);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberError, setMemberError] = useState("");

  const [dialog, setDialog] = useState<GroupAction | null>(null);
  const [notice, setNotice] = useState<Feedback | null>(null);

  const searchTerm = useDebouncedValue(search);
  const memberTerm = useDebouncedValue(memberSearch);
  const groupKey = JSON.stringify([filter, searchTerm]);
  const [loadedGroupKey, setLoadedGroupKey] = useState("");
  const memberPages = useCursorPagination(JSON.stringify([activeId, memberTerm, memberStatus]));
  const [memberPage, setMemberPage] = useState<{ total: number; nextCursor: string | null }>({
    total: 0,
    nextCursor: null,
  });

  const groupRequest = useRef(0);

  const loadGroups = useCallback(
    async (signal?: AbortSignal) => {
      const request = ++groupRequest.current;
      setRefreshing(true);
      setError("");
      try {
        const rows = await fetch(
          `/api/platform/partner-groups?${new URLSearchParams({
            includeArchived: "1",
            status: filter,
            search: searchTerm,
          })}`,
          { cache: "no-store", signal: signal ?? null },
        ).then((response) => read<Group[] | { items: Group[] }>(response, "Unable to load groups."));
        if (!signal?.aborted && request === groupRequest.current) {
          setGroups(Array.isArray(rows) ? rows : rows.items ?? []);
          setLoadedGroupKey(groupKey);
        }
      } catch (cause) {
        if (!signal?.aborted && request === groupRequest.current) {
          setError(requestErrorMessage(cause, "Unable to load groups."));
        }
      } finally {
        if (!signal?.aborted && request === groupRequest.current) {
          setLoaded(true);
          setRefreshing(false);
        }
      }
    },
    [filter, searchTerm, groupKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadGroups(controller.signal);
    return () => controller.abort();
  }, [loadGroups]);

  const visibleGroups = loadedGroupKey === groupKey ? groups : [];

  useEffect(() => {
    if (loaded) {
      setActiveId((current) =>
        visibleGroups.some((group) => group.id === current)
          ? current
          : visibleGroups[0]?.id ?? null,
      );
    }
  }, [loaded, visibleGroups]);

  useEffect(() => {
    setSelected([]);
    setMembers([]);
    setMembersGroupId(null);
    setMemberError("");
    if (!activeId) {
      setMembersLoading(false);
      return;
    }
    const controller = new AbortController();
    setMembersLoading(true);
    void fetch(
      `/api/platform/partner-groups/${activeId}/members?${new URLSearchParams({
        paged: "1",
        search: memberTerm,
        status: memberStatus,
        limit: String(memberPages.size),
        ...(memberPages.cursor ? { cursor: memberPages.cursor } : {}),
      })}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then((response) =>
        read<{ items: Partner[]; total: number; nextCursor: string | null }>(
          response,
          "Unable to load group members.",
        ),
      )
      .then((rows) => {
        if (controller.signal.aborted) return;
        setMembers(rows.items);
        setMemberPage(rows);
        setMembersGroupId(activeId);
        if (!memberTerm && memberStatus === "ALL") {
          setGroups((current) =>
            current.map((group) =>
              group.id === activeId && group.partnerCount !== rows.total
                ? { ...group, partnerCount: rows.total }
                : group,
            ),
          );
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setMemberError(requestErrorMessage(cause, "Unable to load group members."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setMembersLoading(false);
      });
    return () => controller.abort();
  }, [activeId, memberRevision, memberTerm, memberStatus, memberPages.cursor, memberPages.size]);

  const group = groups.find((row) => row.id === activeId);
  const currentMembers = membersGroupId === activeId ? members : [];
  const visibleMembers = currentMembers;
  const selectedMembers = currentMembers.filter((partner) => selected.includes(partner.id));
  const allVisibleSelected =
    visibleMembers.length > 0 && visibleMembers.every((partner) => selected.includes(partner.id));
  const ready = Boolean(group && membersGroupId === activeId && !membersLoading && !memberError);

  function savedGroup(saved: SavedGroup) {
    const action = dialog?.kind;
    setGroups((current) => {
      const existing = current.find((row) => row.id === saved.id);
      return [
        ...current.filter((row) => row.id !== saved.id),
        {
          ...existing,
          ...saved,
          partnerCount: saved.partnerCount ?? existing?.partnerCount ?? 0,
          productCount: saved.productCount ?? existing?.productCount ?? 0,
        },
      ].sort((a, b) => a.name.localeCompare(b.name));
    });
    setSearch(saved.name.slice(0, 100));
    setFilter(saved.isArchived ? "ARCHIVED" : "ACTIVE");
    setActiveId(saved.id);
    setDialog(null);
    const msg =
      action === "create"
        ? "Group created."
        : action === "copy"
          ? "Group copied."
          : action === "archive"
            ? "Group archived."
            : action === "restore"
              ? "Group restored."
              : "Group updated.";
    toast.success(t(msg), { title: t("Partner Groups") });
    setNotice({ kind: action ?? "edit" });
    setMemberRevision((value) => value + 1);
    setPanel("members");
    setMemberSearch("");
    setMemberStatus("ALL");
  }

  function savedMembers(changed: number) {
    const action = dialog;
    if (!action || (action.kind !== "add" && action.kind !== "remove")) return;
    setGroups((current) =>
      current.map((row) =>
        row.id === action.group.id
          ? {
              ...row,
              partnerCount: Math.max(
                0,
                row.partnerCount + (action.kind === "add" ? changed : -changed),
              ),
            }
          : row,
      ),
    );
    setDialog(null);
    setSelected([]);
    setMemberRevision((value) => value + 1);
    const msg =
      action.kind === "add"
        ? "{count} partners added to the group."
        : "{count} partners removed from the group.";
    toast.success(t(msg, { count: changed }), { title: t("Group Members") });
    setNotice({ kind: action.kind, count: changed });
    void loadGroups();
  }

  const exportUrl = group
    ? `/api/platform/partner-groups/${group.id}/members/export?${new URLSearchParams({
        search: memberSearch.trim(),
        status: memberStatus,
      })}`
    : "";

  const activeGroups = groups.filter((g) => !g.isArchived);
  const archivedGroups = groups.filter((g) => g.isArchived);
  const totalAgencies = activeGroups.reduce((acc, g) => acc + (g.partnerCount || 0), 0);
  const totalLinkedTours = activeGroups.reduce((acc, g) => acc + (g.productCount || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        variant="banner"
        eyebrow={translateUi("Network & Agencies")}
        title={translateUi("Partner groups")}
        description={translateUi("Organize agencies and manage their tour access.")}
        actions={
          <Button
            permission="partner_groups.edit"
            className="gap-1.5"
            onClick={() => {
              setNotice(null);
              setDialog({ kind: "create" });
            }}
          >
            <Plus className="size-4" />
            <T source="New group" />
          </Button>
        }
      />

      {/* Executive Metric Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="flex items-center gap-3.5 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <UsersRound className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <T source="Partner Groups" />
            </p>
            <p className="text-2xl font-bold tabular-nums tracking-tight text-foreground">
              <NumberTicker value={activeGroups.length} />{" "}
              <span className="text-xs font-normal text-muted-foreground">
                <T source="active" />
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              {archivedGroups.length > 0
                ? t("{count} archived in directory", { count: archivedGroups.length })
                : t("All groups active")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Building2 className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <T source="Enrolled Agencies" />
            </p>
            <p className="text-2xl font-bold tabular-nums tracking-tight text-foreground">
              <NumberTicker value={totalAgencies} />{" "}
              <span className="text-xs font-normal text-muted-foreground">
                <T source="members" />
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              <T source="Across active partner groups" />
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Compass className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <T source="Connected Tours" />
            </p>
            <p className="text-2xl font-bold tabular-nums tracking-tight text-foreground">
              <NumberTicker value={totalLinkedTours} />{" "}
              <span className="text-xs font-normal text-muted-foreground">
                <T source="rules" />
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              <T source="Tours with group access rules" />
            </p>
          </div>
        </div>
      </div>

      {notice ? (
        <FormAlert
          variant="success"
          message={
            notice.kind === "add"
              ? t("{count} partners added to the group.", { count: notice.count ?? 0 })
              : notice.kind === "remove"
                ? t("{count} partners removed from the group.", { count: notice.count ?? 0 })
                : notice.kind === "create"
                  ? t("Group created.")
                  : notice.kind === "copy"
                    ? t("Group copied.")
                    : notice.kind === "archive"
                      ? t("Group archived.")
                      : notice.kind === "restore"
                        ? t("Group restored.")
                        : t("Group updated.")
          }
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm"
        >
          <p className="text-destructive font-medium">{t(error)}</p>
          {visibleGroups.length > 0 && <p><T source="Showing the last loaded results." /></p>}
          <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void loadGroups()}>
            <T source="Retry" />
          </Button>
        </div>
      )}

      {/* Main Two-Column Directory & Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[21rem_minmax(0,1fr)]">
        {/* Left Column: Group Directory */}
        <section
          aria-label={t("Group directory")}
          className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs"
        >
          <div className="space-y-3 border-b border-border/70 bg-muted/10 p-3.5 sm:p-4">
            <div className="relative">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label={t("Search groups")}
                placeholder={t("Search groups")}
                value={search}
                maxLength={100}
                className="ps-9 pe-8 rounded-xl h-9.5 text-xs bg-background"
                onChange={(event) => setSearch(event.target.value)}
              />
              {search ? (
                <button
                  type="button"
                  aria-label={t("Clear search")}
                  onClick={() => setSearch("")}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 grid size-5 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <div className="flex-1">
                <Select
                  aria-label={t("Group status")}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value as GroupFilter)}
                  className="h-8.5 rounded-xl text-xs font-medium"
                >
                  <option value="ACTIVE">{t("Active")}</option>
                  <option value="ARCHIVED">{t("Archived")}</option>
                  <option value="ALL">{t("All")}</option>
                </Select>
              </div>
              <div className="flex gap-1 rounded-xl bg-muted/50 p-0.5 border border-border/60">
                {(["ACTIVE", "ARCHIVED", "ALL"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={cn(
                      "rounded-lg px-2 py-1 text-[11px] font-semibold transition-all cursor-pointer",
                      filter === status
                        ? "fp-selected-control shadow-2xs font-bold"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    onClick={() => setFilter(status)}
                  >
                    {t(status === "ACTIVE" ? "Active" : status === "ARCHIVED" ? "Archived" : "All")}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            className="max-h-72 space-y-1 overflow-y-auto p-2 sm:max-h-[38rem]"
            aria-busy={refreshing}
          >
            {(!loaded || loadedGroupKey !== groupKey) && !error ? (
              <div
                role="status"
                className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"
              >
                <LoaderCircle className="size-4 animate-spin text-primary" />
                <T source="Loading groups…" />
              </div>
            ) : visibleGroups.length ? (
              visibleGroups.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  aria-pressed={activeId === row.id}
                  onClick={() => {
                    setActiveId(row.id);
                    setMemberSearch("");
                    setMemberStatus("ALL");
                    setPanel("members");
                  }}
                  className={cn(
                    "group flex w-full items-start gap-3 rounded-xl border p-2.5 sm:p-3 text-start transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    activeId === row.id
                      ? "border-primary/50 bg-primary/5 shadow-2xs dark:bg-primary/10"
                      : "border-transparent hover:border-border hover:bg-muted/40",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl transition-colors",
                      activeId === row.id
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground group-hover:bg-muted/80",
                    )}
                  >
                    <UsersRound className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {t(row.name)}
                      </span>
                      {row.isArchived ? (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-medium shrink-0">
                          <T source="Archived" />
                        </Badge>
                      ) : (
                        <span className="size-2 rounded-full bg-emerald-500 shrink-0" title={t("Active")} />
                      )}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {t("{partners} members · {tours} tours", {
                        partners: row.partnerCount,
                        tours: row.productCount,
                      })}
                    </span>
                  </span>
                  <ChevronRight className="mt-2 size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                </button>
              ))
            ) : (
              !error && <div className="space-y-3 px-3 py-12 text-center text-sm text-muted-foreground">
                <UsersRound className="mx-auto size-7 text-muted-foreground/50" />
                <p>
                  <T source="No groups match these filters." />
                </p>
                {(search || filter !== "ACTIVE") && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-xs"
                    onClick={() => {
                      setSearch("");
                      setFilter("ACTIVE");
                    }}
                  >
                    <T source="Clear filters" />
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Selected Group Detail Workspace */}
        <section
          aria-label={t("Selected group")}
          className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs"
        >
          {group ? (
            <>
              {/* Group Workspace Header */}
              <div className="relative border-b border-border/70 bg-card p-5 sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="min-w-0 max-w-full break-words text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                        {group.localizedName ?? group.name}
                      </h2>
                      {group.isArchived ? (
                        <Badge variant="warning" className="text-xs font-semibold">
                          {t("Archived")}
                        </Badge>
                      ) : (
                        <Badge variant="success" className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                          {t("Active")}
                        </Badge>
                      )}
                    </div>
                    {group.description && (
                      <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-muted-foreground">
                        {group.localizedDescription ?? group.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1 text-xs font-semibold text-foreground">
                        <UsersRound className="size-3.5 text-primary" aria-hidden="true" />
                        <span>
                          {t("{partners} members · {tours} linked tours", {
                            partners: group.partnerCount,
                            tours: group.productCount,
                          })}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8.5 rounded-xl gap-1.5 text-xs font-semibold shadow-2xs border-white/80 bg-white/45 text-[#0b1329] backdrop-blur-md hover:border-[#d4af37]/60 hover:bg-white/70 hover:text-[#0b1329] dark:border-white/20 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/10 dark:hover:text-white"
                      onClick={() => setDialog({ kind: "edit", group })}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                      <T source="Edit group" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8.5 rounded-xl gap-1.5 text-xs font-semibold shadow-2xs border-white/80 bg-white/45 text-[#0b1329] backdrop-blur-md hover:border-[#d4af37]/60 hover:bg-white/70 hover:text-[#0b1329] dark:border-white/20 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/10 dark:hover:text-white"
                      disabled={!group.partnerCount}
                      onClick={() => setDialog({ kind: "preview", group })}
                    >
                      <ShieldCheck className="size-3.5" aria-hidden="true" />
                      <T source="Test access" />
                    </Button>
                    <ActionMenu
                      trigger={
                        <Button
                          size="icon"
                          variant="outline"
                          className="size-8.5 rounded-xl p-0 shadow-2xs border-white/80 bg-white/45 text-[#0b1329] backdrop-blur-md hover:border-[#d4af37]/60 hover:bg-white/70 hover:text-[#0b1329] dark:border-white/20 dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/10 dark:hover:text-white"
                          aria-label={t("Group actions")}
                        >
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                      }
                    >
                      <ActionMenuItem
                        disabled={group.isArchived}
                        onSelect={() => setDialog({ kind: "connect", group })}
                      >
                        <ArrowUpRight className="size-4" />
                        <T source="Connect a tour" />
                      </ActionMenuItem>
                      <ActionMenuItem onSelect={() => setDialog({ kind: "copy", group })}>
                        <Copy className="size-4" />
                        <T source="Copy group" />
                      </ActionMenuItem>
                      <ActionMenuItem asChild>
                        <a href={exportUrl} download>
                          <Download className="size-4" />
                          <T source="Export filtered members" />
                        </a>
                      </ActionMenuItem>
                      <ActionMenuSeparator />
                      <ActionMenuItem
                        className={group.isArchived ? "" : "text-destructive"}
                        onSelect={() =>
                          setDialog({
                            kind: group.isArchived ? "restore" : "archive",
                            group,
                          })
                        }
                      >
                        {group.isArchived ? (
                          <RefreshCw className="size-4" />
                        ) : (
                          <Archive className="size-4" />
                        )}
                        {t(group.isArchived ? "Restore group" : "Archive group")}
                      </ActionMenuItem>
                    </ActionMenu>
                  </div>
                </div>
              </div>

              {/* Modern Segmented Navigation Tabs */}
              <Tabs.Root
                value={panel}
                onValueChange={setPanel}
                dir={direction === "RTL" ? "rtl" : "ltr"}
              >
                <Tabs.List
                  aria-label={t("Group views")}
                  className="mx-5 mt-4 sm:mx-6 flex gap-1 rounded-xl bg-muted/40 p-1 border border-border/60"
                >
                  {[
                    { id: "members", label: t("Members"), count: group.partnerCount },
                    { id: "tours", label: t("Linked tours"), count: group.productCount },
                    { id: "activity", label: t("Activity") },
                  ].map((tab) => (
                    <Tabs.Trigger
                      key={tab.id}
                      value={tab.id}
                      className="fp-tab-trigger group flex flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>{t(tab.label)}</span>
                      {tab.count !== undefined && (
                        <span data-slot="tab-badge" className="rounded-md px-1.5 py-0.2 text-[10px] font-bold tabular-nums">
                          {tab.count}
                        </span>
                      )}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>

                {/* Tab 1: Members Management */}
                <Tabs.Content
                  value="members"
                  className="space-y-4 p-5 outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold tracking-tight text-foreground">
                        <T source="Group members" />
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <T source="Partner agencies included in this access group." />
                      </p>
                    </div>
                    <Button
                      permission="partner_groups.edit"
                      size="sm"
                      className="ms-auto h-8.5 rounded-xl gap-1.5 text-xs font-semibold"
                      disabled={!ready || group.isArchived}
                      onClick={() => setDialog({ kind: "add", group })}
                    >
                      <Plus className="size-4" />
                      <T source="Add partners" />
                    </Button>
                  </div>

                  {group.isArchived && (
                    <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3.5 py-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <T source="Restore this group to change its members." />
                    </p>
                  )}

                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        aria-label={t("Search members")}
                        placeholder={t("Search members")}
                        value={memberSearch}
                        maxLength={100}
                        className="ps-9 rounded-xl h-9.5 text-xs"
                        onChange={(event) => setMemberSearch(event.target.value)}
                      />
                    </div>
                    <Select
                      aria-label={t("Member status")}
                      value={memberStatus}
                      onChange={(event) => setMemberStatus(event.target.value)}
                      className="h-9.5 rounded-xl text-xs"
                    >
                      <option value="ALL">{t("All statuses")}</option>
                      {[
                        "DRAFT",
                        "PENDING_REVIEW",
                        "CHANGES_REQUESTED",
                        "ACTIVE",
                        "SUSPENDED",
                        "REJECTED",
                        "ARCHIVED",
                      ].map((status) => (
                        <option key={status} value={status}>
                          {localizedCode(status, t)}
                        </option>
                      ))}
                    </Select>
                  </div>

                  {/* Batch Actions Toolbar */}
                  {selectedMembers.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2 text-xs text-destructive animate-in fade-in-0 duration-150">
                      <div className="flex items-center gap-2 font-semibold">
                        <UsersRound className="size-4" />
                        <span>
                          {t("{count} agencies selected", { count: selectedMembers.length })}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs rounded-lg"
                          onClick={() => setSelected([])}
                        >
                          <T source="Deselect all" />
                        </Button>
                        <Button
                          permission="partner_groups.edit"
                          variant="destructive"
                          size="sm"
                          className="h-7 gap-1 text-xs rounded-lg font-semibold"
                          onClick={() =>
                            setDialog({
                              kind: "remove",
                              group,
                              partners: selectedMembers,
                            })
                          }
                        >
                          <Trash2 className="size-3.5" />
                          <T source="Remove selected" /> ({selectedMembers.length})
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Members List Table */}
                  {membersLoading ? (
                    <div
                      role="status"
                      className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"
                    >
                      <LoaderCircle className="size-4 animate-spin text-primary" />
                      <T source="Loading members…" />
                    </div>
                  ) : memberError ? (
                    <div
                      role="alert"
                      className="space-y-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm"
                    >
                      <p className="text-destructive font-medium">{t(memberError)}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setMemberRevision((value) => value + 1)}
                      >
                        <T source="Retry" />
                      </Button>
                    </div>
                  ) : visibleMembers.length ? (
                    <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-3.5 py-2.5">
                        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-muted-foreground">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={allVisibleSelected}
                            disabled={group.isArchived || !ready}
                            onChange={(event) =>
                              setSelected(
                                event.target.checked
                                  ? visibleMembers.map((partner) => partner.id)
                                  : [],
                              )
                            }
                          />
                          <T source="Select visible members" />
                        </label>
                        <span className="text-xs font-medium text-muted-foreground">
                          {t("{count} agencies", { count: visibleMembers.length })}
                        </span>
                      </div>

                      <div className="divide-y divide-border/60">
                        {visibleMembers.map((partner) => (
                          <div
                            key={partner.id}
                            className="flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-muted/20"
                          >
                            <input
                              type="checkbox"
                              className="size-4 shrink-0 accent-primary"
                              aria-label={t("Select {name}", { name: t(partnerName(partner)) })}
                              checked={selected.includes(partner.id)}
                              disabled={group.isArchived || !ready}
                              onChange={(event) =>
                                setSelected((current) =>
                                  event.target.checked
                                    ? [...current, partner.id]
                                    : current.filter((id) => id !== partner.id),
                                )
                              }
                            />
                            <span className="flex size-8.5 shrink-0 items-center justify-center rounded-lg bg-primary/10 font-bold text-xs text-primary">
                              {(partner.displayName || partner.legalName).slice(0, 2).toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1">
                              <Link
                                href={`/partners/${partner.id}`}
                                className="block break-words text-sm font-semibold text-foreground hover:text-primary hover:underline"
                              >
                                {t(partnerName(partner))}
                              </Link>
                              {partner.displayName &&
                                partner.displayName !== partner.legalName && (
                                  <span className="block break-words text-xs text-muted-foreground">
                                    {t(partner.legalName)}
                                  </span>
                                )}
                              <span className="mt-0.5 block text-[11px] text-muted-foreground sm:hidden">
                                {localizedCode(partner.status, t)}
                              </span>
                            </span>
                            <Badge
                              variant={
                                partner.status === "ACTIVE"
                                  ? "success"
                                  : partner.status === "SUSPENDED"
                                    ? "destructive"
                                    : partner.status === "PENDING_REVIEW"
                                      ? "warning"
                                      : "outline"
                              }
                              className={cn(
                                "hidden text-[10px] font-semibold sm:inline-flex",
                                partner.status === "ACTIVE" && "text-emerald-800 dark:text-emerald-200",
                              )}
                            >
                              {localizedCode(partner.status, t)}
                            </Badge>
                            <Button
                              permission="partner_groups.edit"
                              variant="ghost"
                              size="icon"
                              className="size-8 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                              aria-label={t("Remove {name}", { name: t(partnerName(partner)) })}
                              disabled={group.isArchived || !ready}
                              onClick={() =>
                                setDialog({
                                  kind: "remove",
                                  group,
                                  partners: [partner],
                                })
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-border/80 bg-muted/15 px-4 py-12 text-center">
                      <span className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/10 text-primary shadow-2xs">
                        <UsersRound className="size-5" />
                      </span>
                      <p className="text-sm font-bold tracking-tight text-foreground">
                        {t(
                          memberSearch || memberStatus !== "ALL"
                            ? "No members match these filters."
                            : "No members yet",
                        )}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        <T source="Add partner agencies to start using this group." />
                      </p>
                    </div>
                  )}

                  {/* Smart Pagination */}
                  {Boolean(
                    (memberPage.nextCursor ||
                      memberPages.page > 1 ||
                      memberPage.total > memberPages.size) &&
                      currentMembers.length > 0,
                  ) ? (
                    <div className="pt-2">
                      <Pagination
                        label={t("Member pages")}
                        navigation={memberPages}
                        nextCursor={memberPage.nextCursor}
                        count={currentMembers.length}
                        total={memberPage.total}
                        busy={membersLoading}
                      />
                    </div>
                  ) : visibleMembers.length > 0 && !membersLoading ? (
                    <p className="pt-1 text-center text-xs text-muted-foreground">
                      {t("Showing all {count} member agencies", { count: visibleMembers.length })}
                    </p>
                  ) : null}
                </Tabs.Content>

                {/* Tab 2: Linked Tours */}
                <Tabs.Content
                  value="tours"
                  className="p-5 outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 sm:p-6"
                >
                  <GroupLinkedTours
                    key={group.id}
                    group={group}
                    revision={memberRevision}
                    onConnect={() => setDialog({ kind: "connect", group })}
                    onPreview={(productId) => setDialog({ kind: "preview", group, productId })}
                  />
                </Tabs.Content>

                {/* Tab 3: Activity Audit Log */}
                <Tabs.Content
                  value="activity"
                  className="p-5 outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 sm:p-6"
                >
                  <GroupActivity
                    key={group.id}
                    groupId={group.id}
                    revision={memberRevision}
                  />
                </Tabs.Content>
              </Tabs.Root>

              {/* Bottom Information Accordion */}
              <details className="border-t border-border/70 bg-muted/20 px-5 py-3.5 sm:px-6">
                <summary className="cursor-pointer text-xs font-semibold text-foreground flex items-center gap-1.5 select-none hover:text-primary transition-colors">
                  <Info className="size-3.5 text-muted-foreground" />
                  <T source="How groups connect to tours" />
                </summary>
                <div className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground ps-5">
                  <p>
                    <T source="Choose this group in a tour's Operations → Partner access settings. Prices and capacity are managed separately." />
                  </p>
                  <p>
                    <T source="Use restricted visibility to limit a tour to selected groups. Exclusions take priority. Membership changes apply to future access; existing bookings are kept." />
                  </p>
                </div>
              </details>
            </>
          ) : (
            <div className="px-6 py-20 text-center">
              <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary shadow-2xs">
                <FolderOpen className="size-6" />
              </span>
              <h2 className="text-lg font-bold tracking-tight text-foreground">
                <T source="Choose a group" />
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                <T source="Select a group from the directory or create a new one." />
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Action Dialogs */}
      {(dialog?.kind === "create" || dialog?.kind === "edit") && (
        <GroupFormDialog
          key={dialog.kind === "edit" ? dialog.group.id : "new"}
          group={dialog.kind === "edit" ? dialog.group : undefined}
          onClose={() => setDialog(null)}
          onSaved={savedGroup}
        />
      )}
      {(dialog?.kind === "archive" || dialog?.kind === "restore") && (
        <GroupStatusDialog
          group={dialog.group}
          onClose={() => setDialog(null)}
          onSaved={savedGroup}
        />
      )}
      {(dialog?.kind === "add" || dialog?.kind === "remove") && (
        <MembershipDialog
          group={dialog.group}
          action={dialog.kind === "add" ? "ADD" : "REMOVE"}
          members={currentMembers}
          targets={dialog.kind === "remove" ? dialog.partners : undefined}
          onClose={() => setDialog(null)}
          onSaved={savedMembers}
        />
      )}
      {dialog?.kind === "copy" && (
        <GroupCopyDialog
          group={dialog.group}
          onClose={() => setDialog(null)}
          onSaved={savedGroup}
        />
      )}
      {dialog?.kind === "connect" && (
        <GroupConnectTourDialog
          group={dialog.group}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "preview" && (
        <GroupAccessPreviewDialog
          group={dialog.group}
          initialProductId={dialog.productId}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
