"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { displayDate } from "@/lib/date-display";

import { uiDateTimeFormat } from "@/lib/locale-format";


import Link from "next/link";
import { useEffect, useId, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  FolderOpen,
  Info,
  LoaderCircle,
  Search,
  ShieldCheck,
  ShieldX,
} from "lucide-react";

import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

import { T, useLocalization, useT } from "@/components/localization-provider";
import { localizedCode } from "@/components/localized-code";
import { EditorDialog } from "@/components/editor-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import type { Group, Partner } from "@/components/partner-group-management";

type Tour = { id: string; name: string; code: string; status: string };
type Rule = { id: string; effect: string; startDate: string | null; endDate: string | null; schedule?: { scheduleType: string; weekdays: number[]; dates: string[]; extraDates: string[] } | null };
type LinkedTour = Tour & { partnerAccessMode: string; rules: Rule[]; ruleCount: number };
type Activity = {
  id: string;
  action: string;
  actorName: string | null;
  createdAt: string;
  reason: string | null;
  count: number | null;
};

const read = readApiData;
export const groupTourUrl = (groupId: string, productId: string) =>
  `/products?${new URLSearchParams({ productId, section: "access", groupId })}`;

function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative min-w-0">
      <Search
        className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        aria-label={label}
        placeholder={label}
        maxLength={100}
        className="ps-9 rounded-xl text-xs h-9.5"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function useGroupRows<T extends { id: string }>(
  groupId: string,
  resource: string,
  search: string,
  revision = 0,
) {
  const term = useDebouncedValue(search);
  const pagination = useCursorPagination(`${groupId}/${resource}/${term}`);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    items: T[];
    total: number;
    nextCursor: string | null;
    loading: boolean;
    error: string;
  }>({ items: [], total: 0, nextCursor: null, loading: true, error: "" });

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, items: [], loading: true, error: "" }));
    const params = new URLSearchParams({
      search: term,
      limit: String(pagination.size),
      ...(pagination.cursor ? { cursor: pagination.cursor } : {}),
    });
    void fetch(`/api/platform/partner-groups/${groupId}/${resource}?${params}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) =>
        read<{ items: T[]; total: number; nextCursor: string | null }>(
          response,
          "Group details could not be loaded.",
        ),
      )
      .then((page) => {
        if (!controller.signal.aborted) setState({ ...page, loading: false, error: "" });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setState((current) => ({
            ...current,
            loading: false,
            error: requestErrorMessage(cause, "Group details could not be loaded."),
          }));
        }
      });
    return () => controller.abort();
  }, [groupId, resource, term, pagination.cursor, pagination.size, retry, revision]);

  return { ...state, pagination, retry: () => setRetry((value) => value + 1) };
}

function Failure({ message, retry }: { message: string; retry: () => void }) {
  const t = useT();
  return (
    <div
      role="alert"
      className="space-y-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-sm"
    >
      <p className="text-sm font-medium text-destructive">{t(message)}</p>
      <Button variant="outline" size="sm" onClick={retry}>
        <T source="Retry" />
      </Button>
    </div>
  );
}

export function GroupCopyDialog({
  group,
  onClose,
  onSaved,
}: {
  group: Group;
  onClose: () => void;
  onSaved: (group: Group) => void;
}) {
  const t = useT(),
    id = useId();
  const [name, setName] = useState(
    t("{name} (copy)", { name: group.name }).slice(0, 200),
  );
  const [description, setDescription] = useState(group.description ?? "");
  const [members, setMembers] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [operationId] = useState(() => crypto.randomUUID());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || name.trim().length < 2) return;
    setBusy(true);
    setError("");
    try {
      const saved = await fetch(
        `/api/platform/partner-groups/${group.id}/duplicate`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            operationId,
            name: name.trim(),
            description: description.trim() || null,
            copyMembers: members,
            reason: reason.trim() || "Group copied",
          }),
        },
      ).then((response) => read<Group>(response, "Group could not be copied."));
      await completeSavedCallback(() => onSaved(saved));
    } catch (cause) {
      setError(requestErrorMessage(cause, "Group could not be copied."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorDialog
      compact
      title={t("Copy group")}
      description={t(
        "Create an active group from this list. Tour access rules stay with the original group.",
      )}
      onClose={onClose}
      busy={busy}
      dirty={
        Boolean(reason) ||
        name !== t("{name} (copy)", { name: group.name }).slice(0, 200) ||
        description !== (group.description ?? "") ||
        !members
      }
      footer={(requestClose) => (
        <>
          <Button variant="outline" onClick={requestClose} disabled={busy}>
            <T source="Cancel" />
          </Button>
          <Button
            permission="partner_groups.edit"
            form={`${id}-copy`}
            type="submit"
            disabled={busy || name.trim().length < 2}
            className="gap-1.5"
          >
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Copy className="size-4" />
            )}
            <T source="Create copy" />
          </Button>
        </>
      )}
    >
      <form id={`${id}-copy`} onSubmit={save} className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t(error)}
          </p>
        )}
        <div className="space-y-1.5">
          <label htmlFor={`${id}-name`} className="text-xs font-semibold text-foreground">
            <T source="Group name" />
          </label>
          <Input
            id={`${id}-name`}
            aria-label={t("Group name")}
            required
            minLength={2}
            maxLength={200}
            disabled={busy}
            value={name}
            className="rounded-xl"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-description`} className="text-xs font-semibold text-foreground">
            <T source="Description (optional)" />
          </label>
          <textarea
            id={`${id}-description`}
            aria-label={t("Description (optional)")}
            maxLength={1000}
            rows={3}
            disabled={busy}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="w-full resize-y rounded-xl border border-input bg-background p-3 text-sm outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 p-3.5 transition-colors hover:bg-muted/30">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            disabled={busy}
            checked={members}
            onChange={(event) => setMembers(event.target.checked)}
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">
              <T source="Copy current members" />
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t("{count} partners will be copied at save time.", {
                count: group.partnerCount,
              })}
            </span>
          </span>
        </label>
        <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5 space-y-2 text-xs">
          <p className="font-semibold text-foreground text-xs uppercase tracking-wider">
            <T source="Copy Summary & Rules" />
          </p>
          <div className="space-y-1.5">
            <div className="flex items-start gap-2">
              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium text-foreground"><T source="Agency Members:" /> </span>
                <span className="text-muted-foreground">
                  {members
                    ? t("{count} partner agencies will be copied into the new group.", { count: group.partnerCount })
                    : t("No partner agencies copied (new group starts empty).")}
                </span>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Info className="size-3.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium text-foreground"><T source="Tour Access Rules:" /> </span>
                <span className="text-muted-foreground">
                  <T source="Not copied. The new group will not inherit access to any tours until explicitly configured." />
                </span>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Info className="size-3.5 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium text-foreground"><T source="Partner Pricing:" /> </span>
                <span className="text-muted-foreground">
                  <T source="Unchanged. Group membership does not grant group pricing; standard partner contract rates apply." />
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="text-xs font-semibold text-foreground">
            <T source="Change reason" />
            <span className="text-muted-foreground font-normal"> (<T source="optional" />)</span>
          </label>
          <Input
            id={`${id}-reason`}
            aria-label={t("Change reason")}
            aria-describedby={`${id}-reason-help`}
            maxLength={1000}
            disabled={busy}
            placeholder={t("Optional note")}
            value={reason}
            className="rounded-xl text-xs"
            onChange={(event) => setReason(event.target.value)}
          />
          <p id={`${id}-reason-help`} className="text-[11px] text-muted-foreground">
            <T source="Optional note for audit history." />
          </p>
        </div>
      </form>
    </EditorDialog>
  );
}

export function GroupConnectTourDialog({
  group,
  onClose,
}: {
  group: Group;
  onClose: () => void;
}) {
  const t = useT();
  const [productId, setProductId] = useState("");
  const [tours, setTours] = useState<Tour[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/platform/catalog/products/lookup", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => read<Tour[]>(res, "Tours could not be loaded."))
      .then((data) => {
        if (!controller.signal.aborted) {
          setTours(data);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(requestErrorMessage(cause, "Tours could not be loaded."));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const selected = tours.find((tour) => tour.id === productId);

  return (
    <EditorDialog
      compact
      title={t("Connect a tour")}
      description={t(
        "Open a tour's Partner access settings with this group selected. Review and save the rule there.",
      )}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            <T source="Cancel" />
          </Button>
          {selected && selected.status !== "ARCHIVED" ? (
            <Button asChild className="gap-1.5">
              <Link href={groupTourUrl(group.id, selected.id)}>
                <T source="Open tour access" />
                <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          ) : (
            <Button disabled>
              <T source="Open tour access" />
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t(error)}
          </p>
        )}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            <T source="Tour" />
          </label>
          <Select
            aria-label={t("Tour")}
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
            disabled={loading}
            className="rounded-xl"
          >
            <option value="">{t("Select a tour")}</option>
            {tours.map((tour) => (
              <option key={tour.id} value={tour.id} disabled={tour.status === "ARCHIVED"}>
                {t(tour.name)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs">
          <span className="font-medium text-foreground">
            <T source="Need a new tour?" />
          </span>
          <Link
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            href={groupTourUrl(group.id, "new")}
          >
            <T source="Create tour" />
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </div>
    </EditorDialog>
  );
}

export function GroupLinkedTours({
  group,
  revision,
  onConnect,
  onPreview,
}: {
  group: Group;
  revision: number;
  onConnect: () => void;
  onPreview: (productId: string) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const page = useGroupRows<LinkedTour>(group.id, "tours", query, revision);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-lg text-xs sm:text-sm text-muted-foreground leading-relaxed">
          <T source="Group rules for each tour. Check access to see the effect of other groups and individual exclusions." />
        </p>
        <Button
          size="sm"
          className="ms-auto h-8.5 rounded-xl gap-1.5 text-xs font-semibold"
          disabled={group.isArchived}
          onClick={onConnect}
        >
          <T source="Connect a tour" />
          <ArrowUpRight className="size-4" />
        </Button>
      </div>

      <p className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/20 px-3.5 py-2 rounded-xl border border-border/60">
        <Info className="size-3.5 shrink-0 text-muted-foreground" />
        <T source="Group membership controls tour booking eligibility only. It does not set unified group pricing; each agency's individual commercial contract prices apply." />
      </p>

      <SearchField label={t("Search linked tours")} value={query} onChange={setQuery} />

      {page.loading ? (
        <div
          role="status"
          className="py-12 text-center text-sm text-muted-foreground flex items-center justify-center gap-2"
        >
          <LoaderCircle className="size-4 animate-spin text-primary" />
          <T source="Loading linked tours…" />
        </div>
      ) : page.error ? (
        <Failure message={page.error} retry={page.retry} />
      ) : !page.items.length ? (
        <div className="rounded-2xl border border-dashed border-border/80 bg-muted/15 p-10 text-center">
          <FolderOpen className="mx-auto mb-3 size-8 text-muted-foreground/60" />
          <p className="text-sm font-bold tracking-tight text-foreground">
            {t(query ? "No tours match your search." : "No linked tours yet")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            <T source="Choose this group in a tour's Partner access settings." />
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
          {page.items.map((tour) => (
            <article
              key={tour.id}
              className="min-w-0 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs hover:shadow-sm hover:border-primary/30 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-sm text-foreground">
                      {t(tour.name)}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {t(tour.code)} · {localizedCode(tour.partnerAccessMode, t)}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-medium shrink-0">
                    {localizedCode(tour.status, t)}
                  </Badge>
                </div>

                <ul className="my-3 space-y-1.5">
                  {tour.rules.slice(0, 3).map((rule) => (
                    <li
                      className="flex items-start gap-2 rounded-lg bg-muted/20 p-2 text-xs border border-border/50"
                      key={rule.id}
                    >
                      {rule.effect === "DENY" ? (
                        <ShieldX className="size-3.5 shrink-0 text-destructive mt-0.5" />
                      ) : (
                        <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "font-semibold",
                            rule.effect === "DENY"
                              ? "text-destructive"
                              : "text-emerald-700 dark:text-emerald-400",
                          )}
                        >
                          {t(rule.effect === "DENY" ? "Excluded" : "Allowed")}
                        </span>
                        <span className="ms-2 text-muted-foreground">
                          {rule.schedule && rule.schedule.scheduleType !== "EVERY_DAY" ? rule.schedule.scheduleType === "WEEKLY" ? t("Every {days}", { days: rule.schedule.weekdays.map(day => t(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][day]!)).join(", ") }) : rule.schedule.dates.map(day => displayDate(day)).join(", ") : rule.startDate || rule.endDate
                            ? t("{from} to {until}", {
                                from: rule.startDate ? displayDate(rule.startDate) : t("Any date"),
                                until: rule.endDate ? displayDate(rule.endDate) : t("Any date"),
                              })
                            : t("All dates")}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                {tour.ruleCount > 3 && (
                  <p className="mb-2 text-[11px] text-muted-foreground">
                    {t("{count} more rules in the tour editor", {
                      count: tour.ruleCount - 3,
                    })}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 mt-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs font-semibold px-2.5"
                  disabled={!group.partnerCount}
                  onClick={() => onPreview(tour.id)}
                >
                  <T source="Check access" />
                </Button>
                <Link
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  href={groupTourUrl(group.id, tour.id)}
                >
                  <T source="Open tour access" />
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      {Boolean(
        (page.nextCursor ||
          page.pagination.page > 1 ||
          (page.total !== undefined && page.total > page.pagination.size)) &&
          page.items.length > 0,
      ) && (
        <Pagination
          label={t("Linked tour pages")}
          navigation={page.pagination}
          nextCursor={page.nextCursor}
          total={page.total}
          count={page.items.length}
          busy={page.loading}
        />
      )}
    </div>
  );
}

export function GroupActivity({
  groupId,
  revision,
}: {
  groupId: string;
  revision: number;
}) {
  const { t, locale } = useLocalization();
  const page = useGroupRows<Activity>(groupId, "activity", "", revision);

  const label = (action: string) =>
    action === "GROUP_CREATED"
      ? t("Group created")
      : action === "GROUP_COPIED"
        ? t("Group copied")
        : action === "GROUP_ARCHIVED"
          ? t("Group archived")
          : action === "GROUP_RESTORED"
            ? t("Group restored")
            : action === "GROUP_MEMBERS_ADD"
              ? t("Partners added")
              : action === "GROUP_MEMBERS_REMOVE"
                ? t("Partners removed")
                : action === "GROUP_MEMBERS_EXPORTED"
                  ? t("Members exported")
                  : t("Group updated");

  function time(value: string) {
    try {
      return uiDateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value));
    } catch {
      return value.slice(0, 16).replace("T", " ");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs sm:text-sm text-muted-foreground">
          <T source="Who changed this group, when and why." />
        </p>
      </div>

      {page.loading ? (
        <div
          role="status"
          className="py-12 text-center text-sm text-muted-foreground flex items-center justify-center gap-2"
        >
          <LoaderCircle className="size-4 animate-spin text-primary" />
          <T source="Loading activity…" />
        </div>
      ) : page.error ? (
        <Failure message={page.error} retry={page.retry} />
      ) : !page.items.length ? (
        <div className="rounded-2xl border border-dashed border-border/80 bg-muted/15 p-8 text-center text-sm text-muted-foreground">
          <T source="No recorded changes yet." />
        </div>
      ) : (
        <ol className="space-y-3">
          {page.items.map((event) => (
            <li
              key={event.id}
              className="rounded-2xl border border-border/70 bg-card p-4 shadow-2xs space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <span className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Clock3 className="size-3.5" />
                  </span>
                  <span>{label(event.action)}</span>
                  {event.count !== null && (
                    <Badge variant="secondary" className="text-xs font-semibold">
                      {event.count}
                    </Badge>
                  )}
                </span>
                <time
                  className="text-xs text-muted-foreground font-medium"
                  dateTime={event.createdAt}
                >
                  {time(event.createdAt)}
                </time>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(event.actorName ?? "System")}
              </p>
              {event.reason && (
                <p className="rounded-xl border border-border/60 bg-muted/30 p-2.5 text-xs text-foreground/90 leading-relaxed break-words">
                  {t(event.reason)}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      {Boolean(
        (page.nextCursor ||
          page.pagination.page > 1 ||
          (page.total !== undefined && page.total > page.pagination.size)) &&
          page.items.length > 0,
      ) && (
        <Pagination
          label={t("Activity pages")}
          navigation={page.pagination}
          nextCursor={page.nextCursor}
          total={page.total}
          count={page.items.length}
          busy={page.loading}
        />
      )}
    </div>
  );
}

type Preview = {
  allowed: boolean;
  canCreateBooking?: boolean;
  productRuleAllowed?: boolean;
  partnerOperationalAllowed?: boolean;
  reason: string;
  partner: Partner;
  serviceDate: string;
  rules: (Rule & { target: string; group: { name: string } | null })[];
};

export function GroupAccessPreviewDialog({
  group,
  initialProductId = "",
  onClose,
}: {
  group: Group;
  initialProductId?: string | undefined;
  onClose: () => void;
}) {
  const t = useT(),
    id = useId();
  const [productId, setProductId] = useState(initialProductId);
  const [partnerId, setPartnerId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));

  const [tours, setTours] = useState<Tour[]>([]);
  const [members, setMembers] = useState<Partner[]>([]);
  const [loadingTours, setLoadingTours] = useState(!initialProductId);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [toursError, setToursError] = useState("");
  const [membersError, setMembersError] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Preview | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/platform/catalog/products/lookup", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => read<Tour[]>(res, "Tours could not be loaded."))
      .then((data) => {
        if (!controller.signal.aborted) {
          setTours(data);
          setLoadingTours(false);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setToursError(requestErrorMessage(cause, "Tours could not be loaded."));
          setLoadingTours(false);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/platform/partner-groups/${group.id}/members`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => read<Partner[]>(res, "Members could not be loaded."))
      .then((data) => {
        if (!controller.signal.aborted) {
          setMembers(data);
          setLoadingMembers(false);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setMembersError(requestErrorMessage(cause, "Members could not be loaded."));
          setLoadingMembers(false);
        }
      });
    return () => controller.abort();
  }, [group.id]);

  useEffect(() => {
    setResult(null);
  }, [productId, partnerId, date]);

  async function check(event: FormEvent) {
    event.preventDefault();
    if (!productId || !partnerId || !date || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const params = new URLSearchParams({
        productId,
        partnerCompanyId: partnerId,
        serviceDate: date,
      });
      setResult(
        await fetch(
          `/api/platform/partner-groups/${group.id}/access-preview?${params}`,
          { cache: "no-store" },
        ).then((response) => read<Preview>(response, "Tour access could not be checked.")),
      );
    } catch (cause) {
      setError(requestErrorMessage(cause, "Tour access could not be checked."));
    } finally {
      setBusy(false);
    }
  }

  const explanation = !result
    ? ""
    : result.reason === "NOT_PUBLISHED"
      ? t("This tour must be published before partners can book it.")
      : result.reason === "CATEGORY_INACTIVE"
        ? t("The tour category is inactive.")
        : result.reason === "EXCLUSION"
          ? t("A matching exclusion takes priority over allowed access.")
          : result.reason === "NO_ALLOW"
            ? t("This restricted tour has no matching allow rule for this date.")
            : result.reason === "PUBLIC"
              ? t("This tour is open to all partners and has no matching exclusion.")
              : t("A matching allow rule gives this partner access on this date.");

  return (
    <EditorDialog
      title={t("Check tour access")}
      description={t(
        "Check a member's access on a service date, including rules from other groups.",
      )}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            <T source="Close" />
          </Button>
          <Button
            permission="partner_groups.edit"
            type="submit"
            form={`${id}-preview`}
            disabled={busy || !productId || !partnerId || !date}
            className="gap-1.5"
          >
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <ShieldCheck className="size-4" />
            )}
            <T source="Check access" />
          </Button>
        </>
      }
    >
      <form id={`${id}-preview`} onSubmit={check} className="space-y-4">
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          {initialProductId && (
            <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs">
              <span className="block font-medium text-muted-foreground">
                <T source="Tour" />
              </span>
              <span className="mt-1 block font-semibold text-sm text-foreground">
                {t(
                  tours.find((tour) => tour.id === initialProductId)?.name ??
                    "Loading tour…",
                )}
              </span>
              {toursError && (
                <p role="alert" className="text-destructive mt-1">
                  {t(toursError)}
                </p>
              )}
            </div>
          )}

          {!initialProductId && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                <T source="Tour" />
              </label>
              <Select
                aria-label={t("Tour")}
                required
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
                disabled={loadingTours}
                className="rounded-xl"
              >
                <option value="">{t("Select a tour")}</option>
                {tours.map((tour) => (
                  <option key={tour.id} value={tour.id}>
                    {t(tour.name)}
                  </option>
                ))}
              </Select>
              {toursError && (
                <p role="alert" className="text-xs text-destructive">
                  {t(toursError)}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              <T source="Partner" />
            </label>
            <Select
              aria-label={t("Partner")}
              required
              value={partnerId}
              onChange={(event) => setPartnerId(event.target.value)}
              disabled={loadingMembers}
              className="rounded-xl"
            >
              <option value="">{t("Select a partner")}</option>
              {members.map((partner) => (
                <option key={partner.id} value={partner.id}>
                  {partner.displayName || partner.legalName}
                </option>
              ))}
            </Select>
            {membersError && (
              <p role="alert" className="text-xs text-destructive">
                {t(membersError)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              <T source="Service date" />
            </label>
            <Input
              aria-label={t("Service date")}
              required
              type="date"
              value={date}
              className="rounded-xl"
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive mt-3">
          {t(error)}
        </p>
      )}
      {result && (() => {
        const isPartnerActive = result.partner.status === "ACTIVE";
        const canBook = result.canCreateBooking ?? (result.allowed && isPartnerActive);
        return (
          <div
            role="status"
            className={cn(
              "space-y-3 rounded-xl border p-4 mt-3",
              canBook
                ? "border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/10"
                : result.allowed && !isPartnerActive
                ? "border-amber-500/30 bg-amber-500/5 dark:bg-amber-500/10"
                : "border-destructive/30 bg-destructive/5 dark:bg-destructive/10",
            )}
          >
            <h3 className="flex items-center gap-2 font-bold text-sm">
              {canBook ? (
                <CheckCircle2 className="size-4.5 text-emerald-600 dark:text-emerald-400" />
              ) : result.allowed && !isPartnerActive ? (
                <AlertTriangle className="size-4.5 text-amber-600 dark:text-amber-400" />
              ) : (
                <ShieldX className="size-4.5 text-destructive" />
              )}
              <span
                className={
                  canBook
                    ? "text-emerald-700 dark:text-emerald-300"
                    : result.allowed && !isPartnerActive
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-destructive"
                }
              >
                {canBook
                  ? t("Access allowed — Eligible to book")
                  : result.allowed && !isPartnerActive
                  ? t("Tour rule allowed — Partner account blocked")
                  : t("Access blocked")}
              </span>
            </h3>
            <div className="space-y-1.5 text-xs text-foreground/90">
              <div className="flex items-center justify-between border-b border-border/50 pb-1">
                <span className="text-muted-foreground"><T source="Tour access rule:" /></span>
                <span className={result.allowed ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold text-destructive"}>
                  {result.allowed ? t("Allowed by group/tour rule") : t("Blocked")}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-border/50 pb-1">
                <span className="text-muted-foreground"><T source="Partner account status:" /></span>
                <span className={isPartnerActive ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold text-amber-700 dark:text-amber-300"}>
                  {localizedCode(result.partner.status, t)}
                  {!isPartnerActive && <T source={"({value0})"} values={{ value0: (t("Must be Active to book")) }} />}
                </span>
              </div>
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-muted-foreground"><T source="Overall booking eligibility:" /></span>
                <span className={canBook ? "font-bold text-emerald-700 dark:text-emerald-300" : "font-bold text-destructive"}>
                  {canBook ? t("Can create bookings") : t("Cannot book")}
                </span>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground pt-1">{explanation}</p>
          {Boolean(result.rules.length) && (
            <details className="pt-1">
              <summary className="cursor-pointer text-xs font-semibold text-foreground hover:underline">
                <T source="Matching rules" />
              </summary>
              <ul className="mt-2 space-y-1.5">
                {result.rules.map((rule) => (
                  <li className="text-xs text-muted-foreground" key={rule.id}>
                    {t(rule.effect === "DENY" ? "Excluded" : "Allowed")} ·{" "}
                    {rule.target === "GROUP"
                      ? t(rule.group?.name ?? "Partner group")
                      : t(rule.target === "PARTNER" ? "Individual partner" : "All partners")}
                  </li>
                ))}
              </ul>
            </details>
          )}
          </div>
        );
      })()}
      <p className="flex gap-2 text-xs leading-5 text-muted-foreground mt-3">
        <Info className="mt-0.5 size-4 shrink-0" />
        <T source="This checks access. Prices, availability and booking requirements are checked during reservation." />
      </p>
    </EditorDialog>
  );
}
