"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";


import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Ban,
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MailPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  ShieldPlus,
  Sparkles,
  UserPlus,
  Users,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import {
  normalizePermissions,
  permissionCatalog,
  presetPermissions,
  rolePresets,
  type BookingScope,
  type PermissionDefinition,
  type RolePreset,
  type Workspace,
} from "@fourth-piramida/access";

import { useAccess } from "@/components/access-provider";
import { useConfirm } from "@/components/confirmation-provider";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { PageHeader } from "@/components/page-header";
import { ActionMenu, ActionMenuItem, ActionMenuSeparator } from "@/components/ui/action-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { ScrollableTabs, type TabItem } from "@/components/ui/scrollable-tabs";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { requestErrorMessage, apiFetch } from "@/lib/api-fetch";
import { cairoDateTimeInput, cairoExpiryToUtc } from "@/lib/staff-access-time";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

import {
  PermissionPicker,
  PermissionToolbar,
} from "./team/permission-picker";
import { RoleTable } from "./team/role-table";
import { RolePreviewSheet } from "./team/role-preview-sheet";
import {
  staffState,
  staffStateTone,
  type Impact,
  type Invitation,
  type Page,
  type Role,
  type RoleDraft,
  type Staff,
  type StaffDraft,
} from "./team/types";

type Tab = "users" | "roles";
type PartnerOption = {
  id: string;
  legalName: string;
  displayName: string | null;
};
const presetLabels: Record<RolePreset, string> = {
  BOOKING: "Booking User",
  FINANCE: "Finance User",
  TOURS: "Tours User",
  READ_ONLY: "Read-only User",
};

const presetIcons: Record<RolePreset, LucideIcon> = {
  BOOKING: CalendarDays,
  FINANCE: WalletCards,
  TOURS: Compass,
  READ_ONLY: Eye,
};

const userStatusOptions = [
  ["ALL", "All statuses"],
  ["ACTIVE", "Active"],
  ["PENDING", "Setup pending"],
  ["SUSPENDED", "Suspended"],
  ["EXPIRED", "Expired"],
  ["EXPIRING", "Expiring within 7 days"],
] as const;



const fallbackError = "Unable to complete the request. Please try again.";

function errorMessage(error: unknown) {
  return requestErrorMessage(error, fallbackError);
}

type StaffFieldKey = "name" | "email" | "role" | "expiry" | "password";

function detectStaffErrorField(error: unknown): StaffFieldKey | null {
  if (!error) return null;

  if (typeof error === "object" && error !== null && "issues" in error) {
    const issues = (error as { issues?: readonly { path: string; message: string }[] }).issues;
    if (Array.isArray(issues)) {
      for (const issue of issues) {
        const path = String(issue.path || "").toLowerCase();
        if (path.includes("email")) return "email";
        if (path.includes("name")) return "name";
        if (path.includes("role") || path.includes("accessroleid")) return "role";
        if (path.includes("password")) return "password";
        if (path.includes("expir")) return "expiry";
      }
    }
  }

  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  if (code === "DUPLICATE_RECORD" || code === "EMAIL_IN_USE" || code === "INVITATION_PENDING") {
    return "email";
  }
  if (code === "ROLE_NOT_FOUND" || code === "ROLE_IN_USE" || code === "INVALID_PERMISSIONS") {
    return "role";
  }
  if (code === "PASSWORD_REQUIRED" || code === "INVALID_PASSWORD") {
    return "password";
  }
  if (code === "INVALID_EXPIRY") {
    return "expiry";
  }

  const message = (
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : ""
  ).toLowerCase();

  if (message.includes("email") || message.includes("e-mail") || message.includes("already in use")) {
    return "email";
  }
  if (message.includes("password")) {
    return "password";
  }
  if (message.includes("role")) {
    return "role";
  }
  if (message.includes("expir")) {
    return "expiry";
  }
  if (message.includes("name")) {
    return "name";
  }

  return null;
}

function sameStaff(left: StaffDraft | null, right: StaffDraft | null) {
  if (!left || !right) return left === right;
  return (
    left.id === right.id &&
    left.name === right.name &&
    left.email === right.email &&
    left.accessRoleId === right.accessRoleId &&
    left.expiryLocal === right.expiryLocal &&
    left.suspended === right.suspended &&
    left.method === right.method &&
    left.temporaryPassword === right.temporaryPassword
  );
}

function sameRole(left: RoleDraft | null, right: RoleDraft | null) {
  if (!left || !right) return left === right;
  return (
    left.id === right.id &&
    left.name === right.name &&
    left.description === right.description &&
    left.bookingScope === right.bookingScope &&
    left.expectedVersion === right.expectedVersion &&
    [...left.permissions].sort().join("|") ===
      [...right.permissions].sort().join("|")
  );
}

function removeKeysAndDependents(
  permissions: readonly string[],
  keysToRemove: readonly string[],
  catalog: readonly PermissionDefinition[],
) {
  const removedKeys = new Set(keysToRemove);
  let next = permissions.filter((key) => !removedKeys.has(key));
  let changed = true;
  while (changed) {
    changed = false;
    next = next.filter((key) => {
      const definition = catalog.find((permission) => permission.key === key);
      if (definition?.requires.some((required) => !next.includes(required))) {
        changed = true;
        return false;
      }
      return true;
    });
  }
  return {
    permissions: next,
    removed: permissions.filter((key) => !next.includes(key)),
  };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function formatDateTime(value: string | null, locale: string) {
  if (!value) return null;
  return uiDateTimeFormat(locale === "und" ? "en" : locale, {
    timeZone: "Africa/Cairo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}


export function TeamWorkspace({
  mode,
  partnerId,
  workspaceName,
}: Readonly<{
  mode: "platform" | "partner";
  partnerId?: string;
  workspaceName?: string;
}>) {
  const translateUi = useT();
  const t = useT();
  const { locale: interfaceLocale } = useLocalization();
  const confirm = useConfirm();
  const access = useAccess();
  const router = useRouter();
  const pathname = usePathname();
  const linkedParams = useSearchParams();
  const linkedUserId = linkedParams.get("userId") ?? "";
  const linkedPartnerId = linkedParams.get("partnerId") ?? linkedParams.get("partner") ?? "";

  const isEmbedded = Boolean(partnerId);
  const showWorkspaceManager = mode === "platform" && !isEmbedded;
  const [selectedPartner, setSelectedPartner] = useState(partnerId ?? "");
  const workspace: Workspace =
    mode === "partner" || selectedPartner ? "PARTNER" : "PLATFORM";

  const base = `/api/${mode}`;
  const scopeQuery =
    mode === "platform" && selectedPartner
      ? `partnerCompanyId=${encodeURIComponent(selectedPartner)}`
      : "";
  const url = useCallback(
    (resource: string, query = "") =>
      `${base}/${resource}${
        scopeQuery || query
          ? `?${[scopeQuery, query].filter(Boolean).join("&")}`
          : ""
      }`,
    [base, scopeQuery],
  );

  const [tab, setTab] = useState<Tab>("users");
  const [partnerSearch, setPartnerSearch] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [partners, setPartners] = useState<PartnerOption[]>([]);
  const [partnersLoading, setPartnersLoading] = useState(false);
  const [partnersError, setPartnersError] = useState("");
  const [partnerRevision, setPartnerRevision] = useState(0);
  const debouncedPartnerSearch = useDebouncedValue(partnerSearch, 250);

  const [roles, setRoles] = useState<Role[]>([]);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [rolesError, setRolesError] = useState("");

  const [users, setUsers] = useState<Page<Staff>>({
    items: [],
    nextCursor: null,
    total: 0,
  });
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [userStatus, setUserStatus] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("");

  const [invitations, setInvitations] = useState<Page<Invitation>>({
    items: [],
    nextCursor: null,
  });
  const [invitationsLoading, setInvitationsLoading] = useState(true);
  const [invitesError, setInvitesError] = useState("");
  const [inviteSearch, setInviteSearch] = useState("");
  const [inviteStatusFilter, setInviteStatusFilter] = useState("PENDING");

  const [roleSearch, setRoleSearch] = useState("");
  const [roleScopeFilter, setRoleScopeFilter] = useState("ANY");
  const [permissionSearch, setPermissionSearch] = useState("");
  const [permissionSelectedOnly, setPermissionSelectedOnly] = useState(false);

  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [createdLink, setCreatedLink] = useState("");

  const [roleDraft, setRoleDraft] = useState<RoleDraft | null>(null);
  const [roleBaseline, setRoleBaseline] = useState<RoleDraft | null>(null);
  const [roleImpact, setRoleImpact] = useState<Impact | null>(null);
  const [rolePreview, setRolePreview] = useState<Role | null>(null);
  const [roleDialogError, setRoleDialogError] = useState("");
  const [scopeRemoved, setScopeRemoved] = useState<string[]>([]);

  const [staffDraft, setStaffDraft] = useState<StaffDraft | null>(null);
  const [staffBaseline, setStaffBaseline] = useState<StaffDraft | null>(null);
  const [staffIntent, setStaffIntent] = useState<"user" | "invite">("user");
  const [staffFieldError, setStaffFieldError] = useState<StaffFieldKey | null>(null);

  // Password reset link generated modal state
  const [resetResult, setResetResult] = useState<{
    resetUrl: string;
    email: string;
    name: string;
    expiresAt: string;
  } | null>(null);
  const [copiedResetUrl, setCopiedResetUrl] = useState(false);

  const staffDialogBodyRef = useRef<HTMLDivElement>(null);
  const staffNameInputRef = useRef<HTMLInputElement>(null);
  const staffEmailInputRef = useRef<HTMLInputElement>(null);
  const staffExpiryInputRef = useRef<HTMLInputElement>(null);
  const passwordSectionRef = useRef<HTMLDivElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectAndGoToStaffField = useCallback(
    (field: StaffFieldKey) => {
      setStaffFieldError(field);

      if (
        field === "password" &&
        staffDraft?.method !== "PASSWORD" &&
        staffIntent !== "invite"
      ) {
        setStaffDraft((prev) =>
          prev ? { ...prev, method: "PASSWORD" } : null,
        );
      }

      setTimeout(() => {
        let element: HTMLElement | null = null;
        if (field === "name") {
          element =
            staffNameInputRef.current ??
            document.getElementById("staff-name-input");
        } else if (field === "email") {
          element =
            staffEmailInputRef.current ??
            document.getElementById("staff-email-input");
        } else if (field === "role") {
          element = document.getElementById("staff-role-select");
        } else if (field === "expiry") {
          element =
            staffExpiryInputRef.current ??
            document.getElementById("staff-expiry-input");
        } else if (field === "password") {
          element =
            passwordInputRef.current ??
            document.getElementById("staff-password-input");
        }

        if (element) {
          element.scrollIntoView({
            behavior:
              typeof window !== "undefined" &&
              window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
            block: "center",
          });
          element.focus({ preventScroll: true });
          if (
            element instanceof HTMLInputElement &&
            typeof element.select === "function"
          ) {
            element.select();
          }
        }
      }, 60);
    },
    [staffDraft?.method, staffIntent],
  );

  const handleStaffMethodChange = useCallback(
    (method: "INVITE" | "PASSWORD") => {
      setStaffDraft((prev) => (prev ? { ...prev, method } : null));
      if (method === "PASSWORD") {
        if (scrollTimeoutRef.current) {
          clearTimeout(scrollTimeoutRef.current);
        }
        scrollTimeoutRef.current = setTimeout(() => {
          if (staffDialogBodyRef.current) {
            staffDialogBodyRef.current.scrollTo({
              top: staffDialogBodyRef.current.scrollHeight,
              behavior:
                typeof window !== "undefined" &&
                window.matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "auto"
                  : "smooth",
            });
          }
          passwordSectionRef.current?.scrollIntoView({
            behavior:
              typeof window !== "undefined" &&
              window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
            block: "end",
          });
          passwordInputRef.current?.focus({ preventScroll: true });
        }, 50);
      }
    },
    [],
  );

  const [reassignTarget, setReassignTarget] = useState<Invitation | null>(null);
  const [reassignRoleId, setReassignRoleId] = useState("");
  const [reassignError, setReassignError] = useState("");

  const userQueryKey = `${url("users")}|${userSearch}|${userStatus}|${roleFilter}`;
  const inviteQueryKey = `${url("staff-invitations")}|${inviteSearch}|${inviteStatusFilter}`;
  const userPage = useCursorPagination(userQueryKey, 25);
  const invitePage = useCursorPagination(inviteQueryKey, 25);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (partnerId) {
      setSelectedPartner(partnerId);
      return;
    }
    if (mode !== "platform") return;
    const syncFromUrl = () => {
      if (typeof window === "undefined") return;
      setSelectedPartner(
        linkedPartnerId,
      );
    };
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [mode, partnerId, linkedPartnerId]);

  useEffect(() => {
    setUserSearch(linkedUserId);
    setUserStatus("ALL");
    setRoleFilter("");
    setRoleSearch("");
    setRoleScopeFilter("ANY");
    setInviteSearch("");
    setInviteStatusFilter("PENDING");
    setRoleDraft(null);
    setRoleBaseline(null);
    setRoleImpact(null);
    setRolePreview(null);
    setStaffDraft(null);
    setStaffBaseline(null);
    setStaffIntent("user");
    setReassignTarget(null);
    setCreatedLink("");
    setRoleDialogError("");
    setStaffFieldError(null);
    setReassignError("");
    setRoles([]);
    setUsers({ items: [], nextCursor: null, total: 0 });
    setInvitations({ items: [], nextCursor: null });
    setRolesError("");
    setUsersError("");
    setInvitesError("");
    setRolesLoading(true);
    setUsersLoading(true);
    setInvitationsLoading(true);
  }, [selectedPartner, linkedUserId]);

  useEffect(() => {
    if (mode !== "platform" || isEmbedded) return;
    const controller = new AbortController();
    const query = new URLSearchParams({
      paged: "1",
      limit: "50",
      search: debouncedPartnerSearch,
    });
    if (selectedPartner) query.set("selectedId", selectedPartner);
    setPartnersLoading(true);
    setPartnersError("");
    void apiFetch<{
      items: PartnerOption[];
      selected?: PartnerOption | null;
    }>(`/api/platform/partners/lookup?${query.toString()}`, {
      signal: controller.signal,
    })
      .then((page) => {
        setPartners(
          page.selected && !page.items.some((item) => item.id === page.selected?.id)
            ? [page.selected, ...page.items]
            : page.items,
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setPartnersError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setPartnersLoading(false);
      });
    return () => controller.abort();
  }, [mode, isEmbedded, debouncedPartnerSearch, selectedPartner, partnerRevision]);

  useEffect(() => {
    const controller = new AbortController();
    setRolesLoading(true);
    setRolesError("");
    void apiFetch<Role[]>(url("roles"), { signal: controller.signal })
      .then(setRoles)
      .catch((error) => {
        if (!controller.signal.aborted) setRolesError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setRolesLoading(false);
      });
    return () => controller.abort();
  }, [url, revision]);

  useEffect(() => {
    if (tab !== "users") {
      setUsersLoading(false);
      return;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({
      search: userSearch,
      status: userStatus,
      limit: String(userPage.size),
    });
    if (roleFilter) query.set("roleId", roleFilter);
    if (userPage.cursor) query.set("cursor", userPage.cursor);
    setUsersLoading(true);
    setUsersError("");
    void apiFetch<Page<Staff>>(url("users", query.toString()), {
      signal: controller.signal,
    })
      .then(setUsers)
      .catch((error) => {
        if (!controller.signal.aborted) setUsersError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setUsersLoading(false);
      });
    return () => controller.abort();
  }, [
    tab,
    url,
    userSearch,
    userStatus,
    roleFilter,
    userPage.cursor,
    userPage.size,
    revision,
  ]);



  const catalog = useMemo(
    () => permissionCatalog.filter((permission) => permission.workspaces.includes(workspace)),
    [workspace],
  );
  const permissionLabel = useCallback(
    (key: string) => {
      const permission = catalog.find((item) => item.key === key);
      return permission ? `${t(permission.group)}: ${t(permission.label)}` : key;
    },
    [catalog, t],
  );

  const selectedPartnerOption = partners.find(
    (partner) => partner.id === selectedPartner,
  );
  const workspaceLabel = selectedPartner
    ? selectedPartnerOption?.displayName ||
      selectedPartnerOption?.legalName ||
      workspaceName ||
      t("Selected partner")
    : workspace === "PARTNER"
      ? workspaceName || t("Partner workspace")
      : t("Platform team");

  const pendingInvitations = roles.reduce(
    (total, role) => total + (role._count?.invitations ?? 0),
    0,
  );
  const filteredRoles = useMemo(() => {
    const term = roleSearch.trim().toLocaleLowerCase();
    const filtered = roles.filter((role) => {
      if (
        roleScopeFilter !== "ANY" &&
        role.bookingScope !== roleScopeFilter
      )
        return false;
      if (!term) return true;
      return `${role.name} ${role.description} ${role.permissions
        .map(permissionLabel)
        .join(" ")}`
        .toLocaleLowerCase()
        .includes(term);
    });
    return filtered.sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }, [roles, roleSearch, roleScopeFilter, permissionLabel]);

  const visibleUsers = users.items;

  const tabs = useMemo<TabItem<Tab>[]>(
    () => [
      {
        id: "users",
        label: "Users",
        icon: Users,
        badge: String(users.total ?? 0),
      },
      {
        id: "roles",
        label: "Roles",
        icon: ShieldCheck,
        badge: String(roles.length),
      },
    ],
    [users.total, roles.length],
  );

  function selectWorkspace(id: string) {
    setSelectedPartner(id);
    setPartnerSearch("");
    setSwitcherOpen(false);
    if (mode !== "platform" || isEmbedded || typeof window === "undefined")
      return;
    const params = new URLSearchParams(window.location.search);
    params.delete("userId"); params.delete("partnerId");
    if (id) params.set("partner", id);
    else params.delete("partner");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }

  function openStaff(
    roleId = "",
    user?: Staff,
    intent: "user" | "invite" = "user",
  ) {
    const draft: StaffDraft = {
      ...(user ? { id: user.id } : {}),
      name: user?.name ?? "",
      email: user?.email ?? "",
      accessRoleId: user?.accessRole?.id ?? roleId,
      expiryLocal: cairoDateTimeInput(user?.accessExpiresAt ?? null),
      suspended: Boolean(user?.suspendedAt),
      method: "INVITE",
      temporaryPassword: "",
    };
    setStaffIntent(intent);
    setStaffFieldError(null);
    setStaffDraft(draft);
    setStaffBaseline(draft);
  }

  function closeStaffDialog() {
    if (busy) return;
    if (staffDraft && !sameStaff(staffDraft, staffBaseline)) {
      void confirm({
        title: t("Discard changes?"),
        message: t("Changes to this staff account have not been saved."),
        confirmLabel: t("Discard changes"),
        destructive: true,
      }).then((discard) => {
        if (discard) {
          setStaffDraft(null);
          setStaffBaseline(null);
          setStaffFieldError(null);
        }
      });
      return;
    }
    setStaffDraft(null);
    setStaffBaseline(null);
    setStaffFieldError(null);
  }

  async function saveStaff(event: FormEvent) {
    event.preventDefault();
    if (!staffDraft) return;
    setStaffFieldError(null);

    if (!staffDraft.name.trim() || staffDraft.name.trim().length < 2) {
      toast.error(t("Full name must be at least 2 characters."), {
        title: t("Could not save this account"),
      });
      selectAndGoToStaffField("name");
      return;
    }
    if (
      !staffDraft.email.trim() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(staffDraft.email.trim())
    ) {
      toast.error(t("Please enter a valid email address."), {
        title: t("Could not save this account"),
      });
      selectAndGoToStaffField("email");
      return;
    }
    if (!staffDraft.accessRoleId) {
      toast.error(t("Please choose a role."), {
        title: t("Could not save this account"),
      });
      selectAndGoToStaffField("role");
      return;
    }
    if (!staffDraft.id && staffDraft.method === "PASSWORD") {
      if (
        !staffDraft.temporaryPassword ||
        staffDraft.temporaryPassword.length < 12
      ) {
        toast.error(
          t("Temporary password must be at least 12 characters."),
          {
            title: t("Could not save this account"),
          },
        );
        selectAndGoToStaffField("password");
        return;
      }
    }
    if (staffDraft.expiryLocal) {
      const expiryUtc = cairoExpiryToUtc(staffDraft.expiryLocal);
      if (expiryUtc && new Date(expiryUtc).getTime() <= Date.now()) {
        toast.error(t("Choose an access expiry in the future."), {
          title: t("Could not save this account"),
        });
        selectAndGoToStaffField("expiry");
        return;
      }
    }

    setBusy(true);
    try {
      const body = {
        name: staffDraft.name,
        email: staffDraft.email,
        accessRoleId: staffDraft.accessRoleId,
        accessExpiresAt: cairoExpiryToUtc(staffDraft.expiryLocal),
        ...(staffDraft.id
          ? { suspended: staffDraft.suspended }
          : staffDraft.method === "PASSWORD"
            ? { temporaryPassword: staffDraft.temporaryPassword }
            : {}),
      };
      const result = await apiFetch<{
        invitationUrl?: string;
        verificationEmailSent?: boolean;
      }>(
        url(
          staffDraft.id
            ? `users/${staffDraft.id}`
            : staffDraft.method === "INVITE"
              ? "staff-invitations"
              : "users",
        ),
        {
          method: staffDraft.id ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      setCreatedLink(result.invitationUrl ?? "");
      const successMessage = staffDraft.id
        ? t("Staff account updated. Existing sessions were signed out.")
        : result.invitationUrl
          ? t("Invitation created. Share the invitation link with the user.")
          : t(
              "Account created. The user must verify their email and change their temporary password.",
            );
      toast.success(successMessage, {
        title: staffDraft.id ? t("Team updated") : t("Invitation ready"),
      });
      setStaffDraft(null);
      setStaffBaseline(null);
      setStaffFieldError(null);
      refresh();
    } catch (error) {
      toast.error(errorMessage(error), {
        title: t("Could not save this account"),
      });
      const field = detectStaffErrorField(error);
      if (field) {
        selectAndGoToStaffField(field);
      }
    } finally {
      setBusy(false);
    }
  }

  async function ensurePresetRole(preset: RolePreset) {
    const name = presetLabels[preset];
    const existing = roles.find((role) => role.name === name);
    if (existing) return existing;
    setBusy(true);
    try {
      const created = await apiFetch<Role>(url("roles"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          description: t("Starter permissions for {name}", { name }),
          permissions: presetPermissions(preset, workspace),
          bookingScope: "ALL",
        }),
      });
      setRoles((current) =>
        [...current, created].sort((left, right) =>
          left.name.localeCompare(right.name),
        ),
      );
      return created;
    } catch (error) {
      toast.error(errorMessage(error), { title: t("Could not prepare role") });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function applyStaffPreset(preset: RolePreset) {
    const role = await ensurePresetRole(preset);
    if (!role) return;
    setStaffFieldError((current) => (current === "role" ? null : current));
    setStaffDraft((current) =>
      current ? { ...current, accessRoleId: role.id } : current,
    );
    setStaffBaseline((current) =>
      current ? { ...current, accessRoleId: role.id } : current,
    );
  }

  async function applyFullAdminPreset() {
    const name = t("Full Administrator");
    let role = roles.find((r) => r.name === name);
    if (!role) {
      setBusy(true);
      try {
        const created = await apiFetch<Role>(url("roles"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            description: t(
              "Full administrative access to all workspace features and data.",
            ),
            permissions: normalizePermissions(
              catalog.map((p) => p.key),
              workspace,
              "ALL",
            ),
            bookingScope: "ALL",
          }),
        });
        setRoles((current) =>
          [...current, created].sort((left, right) =>
            left.name.localeCompare(right.name),
          ),
        );
        role = created;
      } catch (error) {
        toast.error(errorMessage(error), {
          title: t("Could not prepare role"),
        });
        return;
      } finally {
        setBusy(false);
      }
    }
    if (role) {
      setStaffFieldError((current) => (current === "role" ? null : current));
      setStaffDraft((current) =>
        current ? { ...current, accessRoleId: role.id } : current,
      );
      setStaffBaseline((current) =>
        current ? { ...current, accessRoleId: role.id } : current,
      );
    }
  }

  function openRoleDraft(draft: RoleDraft) {
    setRoleDialogError("");
    setRoleImpact(null);
    setScopeRemoved([]);
    setPermissionSearch("");
    setPermissionSelectedOnly(false);
    setRoleDraft(draft);
    setRoleBaseline(draft);
  }

  function openRole(role?: Role) {
    openRoleDraft(
      role
        ? {
            id: role.id,
            name: role.name,
            description: role.description,
            permissions: [...role.permissions],
            bookingScope: role.bookingScope,
            expectedVersion: role.version,
          }
        : {
            name: "",
            description: "",
            permissions: [],
            bookingScope: "ALL",
          },
    );
  }

  function duplicateRole(role: Role) {
    setRolePreview(null);
    openRoleDraft({
      name: `${role.name} ${t("copy")}`,
      description: role.description,
      permissions: [...role.permissions],
      bookingScope: role.bookingScope,
    });
  }

  function roleIsDirty() {
    return Boolean(roleImpact) || !sameRole(roleDraft, roleBaseline);
  }

  function closeRoleDialog() {
    if (busy) return;
    if (roleIsDirty()) {
      void confirm({
        title: t("Discard changes?"),
        message: t("Changes to this role have not been saved."),
        confirmLabel: t("Discard changes"),
        destructive: true,
      }).then((discard) => {
        if (discard) {
          setRoleDraft(null);
          setRoleBaseline(null);
          setRoleImpact(null);
          setScopeRemoved([]);
        }
      });
      return;
    }
    setRoleDraft(null);
    setRoleBaseline(null);
    setRoleImpact(null);
    setScopeRemoved([]);
  }

  function togglePermission(
    permission: PermissionDefinition,
    checked: boolean,
  ) {
    if (!roleDraft) return;
    try {
      let permissions = checked
        ? normalizePermissions(
            [...roleDraft.permissions, permission.key],
            workspace,
            roleDraft.bookingScope,
          )
        : roleDraft.permissions.filter((key) => key !== permission.key);
      if (!checked) {
        let changed = true;
        while (changed) {
          const next = permissions.filter((key) => {
            const definition = catalog.find((item) => item.key === key);
            return !definition?.requires.some(
              (required) => !permissions.includes(required),
            );
          });
          changed = next.length !== permissions.length;
          permissions = next;
        }
      }
      setRoleDraft({ ...roleDraft, permissions });
      setRoleImpact(null);
      setRoleDialogError("");
      if (!checked) {
        setScopeRemoved((current) =>
          current.filter((key) => key !== permission.key),
        );
      }
    } catch (error) {
      setRoleDialogError(errorMessage(error));
    }
  }

  function setGroupPermissions(group: string, checked: boolean) {
    if (!roleDraft) return;
    try {
      const groupDefinitions = catalog.filter(
        (permission) => permission.group === group,
      );
      const groupKeys = new Set(groupDefinitions.map((permission) => permission.key));
      let permissions: string[];
      if (checked) {
        permissions = normalizePermissions(
          [
            ...roleDraft.permissions,
            ...groupDefinitions
              .filter(
                (permission) =>
                  !(
                    roleDraft.bookingScope === "ASSIGNED" &&
                    permission.companyWide
                  ),
              )
              .map((permission) => permission.key),
          ],
          workspace,
          roleDraft.bookingScope,
        );
      } else {
        permissions = roleDraft.permissions.filter((key) => !groupKeys.has(key));
        let changed = true;
        while (changed) {
          const next = permissions.filter((key) => {
            const definition = catalog.find((item) => item.key === key);
            return !definition?.requires.some(
              (required) => !permissions.includes(required),
            );
          });
          changed = next.length !== permissions.length;
          permissions = next;
        }
        setScopeRemoved((current) =>
          current.filter((key) => !groupKeys.has(key)),
        );
      }
      setRoleDraft({ ...roleDraft, permissions });
      setRoleImpact(null);
      setRoleDialogError("");
    } catch (error) {
      setRoleDialogError(errorMessage(error));
    }
  }

  const isAllPermissionsSelected = useMemo(() => {
    if (!roleDraft || catalog.length === 0) return false;
    const selectedSet = new Set(roleDraft.permissions);
    return (
      roleDraft.bookingScope === "ALL" &&
      catalog.every((permission) => selectedSet.has(permission.key))
    );
  }, [roleDraft, catalog]);

  function setAllPermissions(checked: boolean) {
    if (!roleDraft) return;
    try {
      if (checked) {
        const allKeys = catalog.map((permission) => permission.key);
        const permissions = normalizePermissions(allKeys, workspace, "ALL");
        setRoleDraft({
          ...roleDraft,
          bookingScope: "ALL",
          permissions,
          name:
            roleDraft.name.trim() === ""
              ? t("Full Administrator")
              : roleDraft.name,
          description:
            roleDraft.description.trim() === ""
              ? t(
                  "Full administrative access to all workspace features and data.",
                )
              : roleDraft.description,
        });
        setScopeRemoved([]);
      } else {
        setRoleDraft({
          ...roleDraft,
          permissions: [],
        });
        setScopeRemoved([]);
      }
      setRoleImpact(null);
      setRoleDialogError("");
    } catch (error) {
      setRoleDialogError(errorMessage(error));
    }
  }

  function applyRolePreset(preset: "FULL_ADMIN" | RolePreset) {
    if (!roleDraft) return;
    try {
      if (preset === "FULL_ADMIN") {
        setAllPermissions(true);
        return;
      }
      const permissions = presetPermissions(preset, workspace);
      setRoleDraft({
        ...roleDraft,
        permissions,
        name:
          roleDraft.name.trim() === ""
            ? t(presetLabels[preset])
            : roleDraft.name,
      });
      setRoleImpact(null);
      setRoleDialogError("");
    } catch (error) {
      setRoleDialogError(errorMessage(error));
    }
  }

  async function requestScopeChange(next: BookingScope) {
    if (!roleDraft || next === roleDraft.bookingScope) return;
    if (next === "ASSIGNED") {
      const companyWideKeys = roleDraft.permissions.filter(
        (key) => catalog.find((permission) => permission.key === key)?.companyWide,
      );
      const result = removeKeysAndDependents(
        roleDraft.permissions,
        companyWideKeys,
        catalog,
      );
      if (result.removed.length > 0) {
        const approved = await confirm({
          title: t("Switch to assigned bookings?"),
          message: t(
            "These permissions require all workspace bookings and will be removed: {permissions}. Switch back before saving to restore them.",
            {
              permissions: result.removed.map(permissionLabel).join(", "),
            },
          ),
          confirmLabel: t("Switch to assigned only"),
        });
        if (!approved) {
          setRoleDraft({ ...roleDraft });
          return;
        }
      }
      setRoleDraft({
        ...roleDraft,
        bookingScope: "ASSIGNED",
        permissions: result.permissions,
      });
      setScopeRemoved((current) => [
        ...new Set([...current, ...result.removed]),
      ]);
      setRoleImpact(null);
      setRoleDialogError("");
      return;
    }

    let permissions = roleDraft.permissions;
    if (scopeRemoved.length > 0) {
      try {
        permissions = normalizePermissions(
          [...roleDraft.permissions, ...scopeRemoved],
          workspace,
          "ALL",
        );
      } catch (error) {
        setRoleDialogError(errorMessage(error));
        return;
      }
    }
    setRoleDraft({ ...roleDraft, bookingScope: "ALL", permissions });
    setScopeRemoved([]);
    setRoleImpact(null);
    setRoleDialogError("");
  }

  async function reviewRole(event: FormEvent) {
    event.preventDefault();
    if (!roleDraft) return;
    setBusy(true);
    setRoleDialogError("");
    try {
      const { id, ...body } = roleDraft;
      const impact = await apiFetch<Impact>(url("roles/preview"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, ...(id ? { roleId: id } : {}) }),
      });
      setRoleImpact(impact);
    } catch (error) {
      setRoleDialogError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveRole() {
    if (!roleDraft || !roleImpact) return;
    setBusy(true);
    setRoleDialogError("");
    try {
      const { id, ...body } = roleDraft;
      await apiFetch<Role>(url(id ? `roles/${id}` : "roles"), {
        method: id ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...body,
          permissions: roleImpact.permissions,
        }),
      });
      toast.success(
        t("Role saved. Affected staff will sign in again with their updated access."),
        { title: t("Role updated") },
      );
      setRoleDraft(null);
      setRoleBaseline(null);
      setRoleImpact(null);
      setScopeRemoved([]);
      refresh();
    } catch (error) {
      setRoleDialogError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteRole(role: Role) {
    if ((role._count?.users ?? 0) > 0 || (role._count?.invitations ?? 0) > 0) {
      toast.error(
        t("Reassign members and cancel pending invitations before deleting this role."),
      );
      return;
    }
    if (
      !(await confirm({
        title: t("Delete role"),
        message: t(
          "Delete this role? This cannot be undone. Roles with assigned users or pending invitations must be reassigned first.",
        ),
        confirmLabel: t("Delete role"),
        destructive: true,
      }))
    )
      return;
    setBusy(true);
    try {
      await apiFetch(url(`roles/${role.id}`), {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: role.version }),
      });
      if (rolePreview?.id === role.id) setRolePreview(null);
      toast.success(t("Role deleted."), { title: t("Role removed") });
      refresh();
    } catch (error) {
      toast.error(errorMessage(error), { title: t("Could not delete role") });
    } finally {
      setBusy(false);
    }
  }

  async function resetStaffPassword(user: Staff) {
    setBusy(true);
    try {
      const response = await apiFetch<{
        resetUrl: string;
        email: string;
        name: string;
        expiresAt: string;
      }>(url(`users/${user.id}/reset-password`), {
        method: "POST",
      });
      setResetResult({
        resetUrl: response.resetUrl,
        email: response.email || user.email,
        name: response.name || user.name,
        expiresAt: response.expiresAt,
      });
      toast.success(t("Password reset link generated successfully."));
    } catch (error) {
      toast.error(errorMessage(error), { title: t("Could not generate password link") });
    } finally {
      setBusy(false);
    }
  }

  async function toggleStaffSuspension(user: Staff) {
    const isSuspended = Boolean(user.suspendedAt);
    const actionLabel = isSuspended ? t("Activate account") : t("Deactivate account");
    const confirmMessage = isSuspended
      ? t("Restore system access and allow {name} to log in?", { name: user.name })
      : t("Deactivate {name}'s account? They will be signed out immediately and blocked from logging in.", { name: user.name });

    if (
      !(await confirm({
        title: actionLabel,
        message: confirmMessage,
        confirmLabel: actionLabel,
        destructive: !isSuspended,
      }))
    )
      return;

    setBusy(true);
    try {
      await apiFetch(url(`users/${user.id}`), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: user.name,
          email: user.email,
          accessRoleId: user.accessRole?.id,
          accessExpiresAt: user.accessExpiresAt,
          suspended: !isSuspended,
        }),
      });
      toast.success(
        isSuspended ? t("Account activated successfully.") : t("Account deactivated successfully."),
      );
      refresh();
    } catch (error) {
      toast.error(errorMessage(error), {
        title: isSuspended ? t("Could not activate account") : t("Could not deactivate account"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function invitationAction(
    invitation: Invitation,
    action: "resend" | "revoke" | "reassign",
    accessRoleId?: string,
  ) {
    setBusy(true);
    try {
      const result = await apiFetch<{ invitationUrl?: string }>(
        url(`staff-invitations/${invitation.id}/${action}`),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(accessRoleId ? { accessRoleId } : {}),
        },
      );
      if (result.invitationUrl) setCreatedLink(result.invitationUrl);
      toast.success(
        action === "resend"
          ? t("Invitation resent.")
          : action === "revoke"
            ? t("Invitation revoked.")
            : t("Invitation role updated."),
        { title: t("Invitation updated") },
      );
      refresh();
      return true;
    } catch (error) {
      if (action === "reassign") setReassignError(errorMessage(error));
      else toast.error(errorMessage(error), { title: t("Invitation action failed") });
      return false;
    } finally {
      setBusy(false);
    }
  }


  async function submitReassign(event: FormEvent) {
    event.preventDefault();
    if (!reassignTarget || !reassignRoleId) return;
    const updated = await invitationAction(
      reassignTarget,
      "reassign",
      reassignRoleId,
    );
    if (updated) {
      setReassignTarget(null);
      setReassignRoleId("");
    }
  }


  function copyInvitationLink() {
    if (!createdLink) return;
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      toast.error(t("Select and copy the invitation link."));
      return;
    }
    void navigator.clipboard
      .writeText(createdLink)
      .then(() => toast.success(t("Invitation link copied.")))
      .catch(() => toast.error(t("Select and copy the invitation link.")));
  }

  function viewRoleMembers(role: Role) {
    setRolePreview(null);
    setRoleFilter(role.id);
    setUserStatus("ALL");
    setUserSearch("");
    setTab("users");
  }

  function clearUserFilters() {
    setUserSearch("");
    setUserStatus("ALL");
    setRoleFilter("");
  }

  function clearRoleFilters() {
    setRoleSearch("");
    setRoleScopeFilter("ANY");
  }

  if (access && !access.owner) return null;

  const userFiltersActive = Boolean(
    userSearch || userStatus !== "ALL" || roleFilter,
  );
  const roleFiltersActive = Boolean(
    roleSearch || roleScopeFilter !== "ANY",
  );
  const inviteFiltersActive = Boolean(
    inviteSearch || inviteStatusFilter !== "PENDING",
  );

  const staffRole = staffDraft
    ? roles.find((role) => role.id === staffDraft.accessRoleId)
    : undefined;
  const reassignRole = reassignTarget
    ? roles.find((role) => role.id === reassignRoleId)
    : undefined;

  const primaryAction =
    tab === "roles" ? (
      <Button
        key="create-role"
        disabled={busy}
        onClick={() => openRole()}
      >
        <ShieldPlus className="size-4" aria-hidden="true" />
        {t("Create role")}
      </Button>
    ) : (
      <Button
        key="add-user"
        disabled={busy}
        onClick={() => openStaff()}
      >
        <UserPlus className="size-4" aria-hidden="true" />
        {t("Add user")}
      </Button>
    );

  return (
    <div className="space-y-5">
      {!isEmbedded ? (
        <PageHeader
          variant="plain"
          title={translateUi("Users & Roles")}
          description={
            workspace === "PARTNER"
              ? t("Manage who can access {workspace} and what they can do.", {
                  workspace: workspaceLabel,
                })
              : t("Manage platform staff, access roles, and invitations.")
          }
          actions={primaryAction}
        />
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                {t("Partner access")}
              </p>
              <h2 className="mt-0.5 text-lg font-semibold tracking-tight">
                {t("Staff users & roles")}
              </h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {t(
                  "Manage staff accounts, access roles, and invitations for {workspace}.",
                  { workspace: workspaceLabel },
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-xl"
              disabled={busy}
              onClick={() => openRole()}
            >
              <ShieldPlus className="size-3.5" aria-hidden="true" />
              {t("Create role")}
            </Button>
            <Button
              size="sm"
              className="h-9 rounded-xl"
              disabled={busy}
              onClick={() => openStaff()}
            >
              <UserPlus className="size-3.5" aria-hidden="true" />
              {t("Add user")}
            </Button>
          </div>
        </section>
      )}

      {showWorkspaceManager ? (
        <section
          aria-label={t("Workspace context")}
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-border/70 bg-card px-3 py-2 shadow-2xs"
        >
          <Building2
            className="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span className="text-[11px] font-medium text-muted-foreground">
            {t("Managing")}
          </span>
          <button
            type="button"
            aria-label={t("Manage workspace")}
            onClick={() => setSwitcherOpen(true)}
            className="inline-flex min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 text-sm font-semibold outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <span className="truncate">{workspaceLabel}</span>
            <ChevronDown
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
          <Badge variant="outline" className="ms-auto">
            {selectedPartner ? t("Partner workspace") : t("Platform team")}
          </Badge>
        </section>
      ) : null}

      {createdLink ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <MailPlus className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <Input
              aria-label={t("Invitation link")}
              className="min-w-0 flex-1 bg-background font-mono text-xs"
              value={createdLink}
              readOnly
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-xl"
              onClick={copyInvitationLink}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              {t("Copy link")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-xl"
              onClick={() => setCreatedLink("")}
            >
              {t("Dismiss")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-clip rounded-2xl border border-border/80 bg-card shadow-xs">
        <div className="flex flex-col gap-3 border-b border-border/70 p-3 sm:p-4 xl:flex-row xl:items-center xl:justify-between">
          <ScrollableTabs
            variant="plain"
            tabs={tabs}
            activeTab={tab}
            onTabChange={(next) => setTab(next)}
            className="min-w-0"
          />

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center xl:justify-end">
            {tab === "users" ? (
              <>
                <div className="relative col-span-2 min-w-0 sm:w-60">
                  <Search
                    className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <SearchInput
                    aria-label={t("Search team")}
                    className="ps-9"
                    placeholder={t("Search by name or email")}
                    value={userSearch}
                    onValueChange={setUserSearch}
                  />
                </div>
                <Select
                  aria-label={t("Filter by role")}
                  className="min-w-0 sm:w-40"
                  value={roleFilter}
                  onChange={(event) => setRoleFilter(event.target.value)}
                >
                  <option value="">{t("All roles")}</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label={t("Filter by status")}
                  className="min-w-0 sm:w-40"
                  value={userStatus}
                  onChange={(event) => setUserStatus(event.target.value)}
                >
                  {userStatusOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </Select>
                {userFiltersActive ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="col-span-2 h-8 justify-self-start rounded-lg px-2 text-[11px] sm:col-auto"
                    onClick={clearUserFilters}
                  >
                    {t("Clear filters")}
                  </Button>
                ) : null}
              </>
            ) : null}

            {tab === "roles" ? (
              <>
                <div className="relative col-span-2 min-w-0 sm:w-60">
                  <Search
                    className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <SearchInput
                    aria-label={t("Search roles")}
                    className="ps-9"
                    placeholder={t("Search by role or permission")}
                    value={roleSearch}
                    onValueChange={setRoleSearch}
                  />
                </div>
                <Select
                  aria-label={t("Filter by booking scope")}
                  className="col-span-2 min-w-0 sm:col-auto sm:w-44"
                  value={roleScopeFilter}
                  onChange={(event) =>
                    setRoleScopeFilter(event.target.value)
                  }
                >
                  <option value="ANY">{t("All scopes")}</option>
                  <option value="ALL">{t("All workspace bookings")}</option>
                  <option value="ASSIGNED">
                    {t("Assigned bookings only")}
                  </option>
                </Select>
                {roleFiltersActive ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="col-span-2 h-8 justify-self-start rounded-lg px-2 text-[11px] sm:col-auto"
                    onClick={clearRoleFilters}
                  >
                    {t("Clear filters")}
                  </Button>
                ) : null}
              </>
            ) : null}

          </div>
        </div>

        <div
          role="tabpanel"
          aria-label={t(tab === "users" ? "Users" : "Roles")}
          aria-busy={tab === "users" ? usersLoading : rolesLoading}
          className="min-w-0"
        >
          {tab === "users" ? (
            <div>
              {usersError ? (
                <div className="border-b border-border/70 p-3">
                  <FormAlert
                    variant="error"
                    title={t("Team accounts could not be loaded")}
                    message={usersError}
                    action={{ label: t("Retry"), onClick: refresh }}
                  />
                </div>
              ) : null}

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[650px] border-separate border-spacing-0 text-sm">
                  <thead className="select-none bg-muted/40 text-[11px] text-muted-foreground">
                    <tr>
                      {[
                        "User",
                        "Role",
                        "Status",
                        "Access expires",
                        "Actions",
                      ].map((label) => (
                        <th
                          key={label}
                          scope="col"
                          className="px-4 py-2.5 text-start font-semibold last:text-end border-b border-border/80"
                        >
                          {t(label)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="[&_td]:border-b [&_td]:border-border/60 [&_tr:last-child_td]:border-b-0">
                    {usersLoading ? (
                      <UserTableSkeleton />
                    ) : visibleUsers.length > 0 ? (
                      visibleUsers.map((user) => {
                        const state = staffState(user);
                        return (
                          <tr
                            key={user.id}
                            className="border-t border-border/60 transition-colors hover:bg-muted/30 group"
                          >
                            <td className="px-4 py-3.5 align-middle">
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-xs font-bold text-primary shadow-2xs">
                                  {initials(user.name)}
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-foreground text-sm tracking-tight">
                                    {user.name}
                                  </p>
                                  <p
                                    className="truncate text-xs text-muted-foreground/80 font-normal"
                                    dir="ltr"
                                  >
                                    {user.email}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 align-middle">
                              {user.accessRole ? (
                                <Badge variant="secondary" className="font-medium text-xs px-2.5 py-0.5 rounded-lg border border-border/60">
                                  {user.accessRole.name}
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="gap-1.5 font-semibold text-xs border-primary/30 bg-primary/5 text-primary px-2.5 py-0.5 rounded-lg">
                                  <ShieldCheck className="size-3 text-primary" aria-hidden="true" />
                                  {t("Workspace owner")}
                                </Badge>
                              )}
                            </td>
                            <td className="px-4 py-3.5 align-middle">
                              <StatusBadge state={state} />
                            </td>
                            <td className="px-4 py-3.5 align-middle">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 text-xs",
                                  state === "Expiring soon" ||
                                    state === "Expired"
                                    ? "font-semibold text-amber-700 dark:text-amber-300"
                                    : "text-muted-foreground",
                                )}
                              >
                                <CalendarClock
                                  className="size-3.5 shrink-0 opacity-70"
                                  aria-hidden="true"
                                />
                                {user.accessExpiresAt
                                  ? formatDateTime(
                                      user.accessExpiresAt,
                                      interfaceLocale,
                                    )
                                  : t("No expiry")}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-end align-middle">
                              <UserRowActions
                                user={user}
                                busy={busy}
                                onEdit={() => openStaff("", user)}
                                onReset={() => void resetStaffPassword(user)}
                                onToggleSuspension={() => void toggleStaffSuspension(user)}
                              />
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={5} className="p-0">
                          <EmptyPanel
                            icon={UserPlus}
                            title={
                              userFiltersActive
                                ? t("No accounts match these filters.")
                                : t("Build your team")
                            }
                            description={
                              userFiltersActive
                                ? t("Try a different search, role, or status.")
                                : t(
                                    "Invite your first teammate and give them exactly the access they need.",
                                  )
                            }
                            action={
                              userFiltersActive ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={clearUserFilters}
                                >
                                  {t("Clear filters")}
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => openStaff()}
                                >
                                  <UserPlus
                                    className="size-3.5"
                                    aria-hidden="true"
                                  />
                                  {t("Add user")}
                                </Button>
                              )
                            }
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-border/60 md:hidden">
                {usersLoading ? (
                  [0, 1, 2].map((item) => (
                    <div key={item} className="p-4">
                      <Skeleton className="h-4 w-2/3" />
                      <Skeleton className="mt-2 h-3 w-full" />
                      <Skeleton className="mt-3 h-6 w-24" />
                    </div>
                  ))
                ) : visibleUsers.length > 0 ? (
                  visibleUsers.map((user) => {
                    const state = staffState(user);
                    return (
                      <section key={user.id} className="min-w-0 p-4">
                        <div className="flex min-w-0 items-start gap-3">
                          <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-xs font-bold text-primary shadow-2xs">
                            {initials(user.name)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-foreground text-sm">
                              {user.name}
                            </p>
                            <p
                              className="truncate text-xs text-muted-foreground"
                              dir="ltr"
                            >
                              {user.email}
                            </p>
                          </div>
                          <UserRowActions
                            user={user}
                            busy={busy}
                            compact
                            onEdit={() => openStaff("", user)}
                            onReset={() => void resetStaffPassword(user)}
                            onToggleSuspension={() => void toggleStaffSuspension(user)}
                          />
                        </div>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {user.accessRole ? (
                            <Badge variant="secondary" className="text-xs font-medium px-2.5 py-0.5 rounded-lg border border-border/60">
                              {user.accessRole.name}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="gap-1.5 font-semibold text-xs border-primary/30 bg-primary/5 text-primary px-2.5 py-0.5 rounded-lg">
                              <ShieldCheck className="size-3 text-primary" aria-hidden="true" />
                              {t("Workspace owner")}
                            </Badge>
                          )}
                          <StatusBadge state={state} />
                        </div>
                        <p
                          className={cn(
                            "mt-2.5 flex items-center gap-1.5 text-xs",
                            state === "Expiring soon" || state === "Expired"
                              ? "font-semibold text-amber-700 dark:text-amber-300"
                              : "text-muted-foreground",
                          )}
                        >
                          <CalendarClock
                            className="size-3.5 shrink-0 opacity-70"
                            aria-hidden="true"
                          />
                          {user.accessExpiresAt
                            ? formatDateTime(
                                user.accessExpiresAt,
                                interfaceLocale,
                              )
                            : t("No expiry")}
                        </p>
                      </section>
                    );
                  })
                ) : (
                  <EmptyPanel
                    icon={UserPlus}
                    title={
                      userFiltersActive
                        ? t("No accounts match these filters.")
                        : t("Build your team")
                    }
                    description={
                      userFiltersActive
                        ? t("Try a different search, role, or status.")
                        : t(
                            "Invite your first teammate and give them exactly the access they need.",
                          )
                    }
                    action={
                      userFiltersActive ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={clearUserFilters}
                        >
                          {t("Clear filters")}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => openStaff()}
                        >
                          <UserPlus className="size-3.5" aria-hidden="true" />
                          {t("Add user")}
                        </Button>
                      )
                    }
                  />
                )}
              </div>

              {!usersLoading && visibleUsers.length > 0 ? (
                <div className="border-t border-border/70">
                  <Pagination
                    embedded
                    navigation={userPage}
                    nextCursor={users.nextCursor}
                    count={visibleUsers.length}
                    total={users.total}
                    busy={busy}
                    label={t("Team accounts pagination")}
                    pageSizes={[12, 25, 50, 100]}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "roles" ? (
            <div>
              {rolesError ? (
                <div className="border-b border-border/70 p-3">
                  <FormAlert
                    variant="error"
                    title={t("Roles could not be loaded")}
                    message={rolesError}
                    action={{ label: t("Retry"), onClick: refresh }}
                  />
                </div>
              ) : null}

              {rolesLoading ? (
                <div className="divide-y divide-border/60">
                  {[0, 1, 2, 3].map((item) => (
                    <div key={item} className="flex items-center gap-4 p-4">
                      <div className="min-w-0 flex-1">
                        <Skeleton className="h-4 w-1/3" />
                        <Skeleton className="mt-2 h-3 w-1/2" />
                      </div>
                      <Skeleton className="hidden h-6 w-28 sm:block" />
                      <Skeleton className="h-8 w-20" />
                    </div>
                  ))}
                </div>
              ) : filteredRoles.length > 0 ? (
                <RoleTable
                  roles={filteredRoles}
                  busy={busy}
                  onPreview={(role) => setRolePreview(role)}
                  onEdit={(role) => openRole(role)}
                  onDuplicate={(role) => duplicateRole(role)}
                  onDelete={(role) => void deleteRole(role)}
                  onViewMembers={(role) => viewRoleMembers(role)}
                />
              ) : (
                <EmptyPanel
                  icon={ShieldPlus}
                  title={
                    roleFiltersActive
                      ? t("No roles match these filters.")
                      : t("Create your first role")
                  }
                  description={
                    roleFiltersActive
                      ? t("Try a different search or booking scope.")
                      : t(
                          "Create a custom role and choose exactly what this team can see and do.",
                        )
                  }
                  action={
                    roleFiltersActive ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={clearRoleFilters}
                      >
                        {t("Clear filters")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openRole()}
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {t("Create role")}
                      </Button>
                    )
                  }
                />
              )}
            </div>
          ) : null}

        </div>
      </div>

      <DialogRoot
        open={Boolean(staffDraft)}
        onOpenChange={(open) => {
          if (!open) closeStaffDialog();
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {staffDraft?.id
                ? t("Edit staff account")
                : staffIntent === "invite"
                  ? t("Invite teammate")
                  : t("Add staff account")}
            </DialogTitle>
            <DialogDescription>
              {staffDraft?.id
                ? t("Update this account's role, access, and status.")
                : staffIntent === "invite"
                  ? t("Send an email invitation to join {workspace}.", {
                      workspace: workspaceLabel,
                    })
                  : t(
                      "Create an account for {workspace} and choose what this person can access.",
                      { workspace: workspaceLabel },
                    )}
            </DialogDescription>
          </DialogHeader>
          {staffDraft ? (
            <form onSubmit={(event) => void saveStaff(event)} noValidate>
              <DialogBody ref={staffDialogBodyRef} className="space-y-5">
                <section className="space-y-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    {t("Person")}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block space-y-1 text-sm">
                      <span>{t("Full name")}</span>
                      <Input
                        id="staff-name-input"
                        ref={staffNameInputRef}
                        aria-label={t("Full name")}
                        autoComplete="name"
                        required
                        minLength={2}
                        maxLength={200}
                        aria-invalid={staffFieldError === "name"}
                        className={cn(
                          staffFieldError === "name" &&
                            "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive",
                        )}
                        value={staffDraft.name}
                        onChange={(event) => {
                          if (staffFieldError === "name") setStaffFieldError(null);
                          setStaffDraft({
                            ...staffDraft,
                            name: event.target.value,
                          });
                        }}
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span>{t("Email address")}</span>
                      <Input
                        id="staff-email-input"
                        ref={staffEmailInputRef}
                        aria-label={t("Email address")}
                        type="email"
                        autoComplete="email"
                        required
                        maxLength={320}
                        aria-invalid={staffFieldError === "email"}
                        className={cn(
                          staffFieldError === "email" &&
                            "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive",
                        )}
                        value={staffDraft.email}
                        onChange={(event) => {
                          if (staffFieldError === "email") setStaffFieldError(null);
                          setStaffDraft({
                            ...staffDraft,
                            email: event.target.value,
                          });
                        }}
                      />
                    </label>
                  </div>
                </section>

                <section className="space-y-3 border-t border-border/70 pt-5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    {t("Access")}
                  </p>

                  {!staffDraft.id ? (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-muted/30 p-2.5">
                      <span className="inline-flex items-center gap-1.5 pe-1 text-[11px] font-medium text-muted-foreground">
                        <Sparkles
                          className="size-3.5 text-primary"
                          aria-hidden="true"
                        />
                        {t("Quick start")}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 rounded-lg bg-background px-2.5 text-[11px] font-semibold text-primary border-primary/30 hover:bg-primary/5 shadow-2xs"
                        disabled={busy || rolesLoading}
                        onClick={() => void applyFullAdminPreset()}
                      >
                        <ShieldCheck
                          className="size-3.5 text-primary"
                          aria-hidden="true"
                        />
                        {t("Full Admin")}
                      </Button>
                      {rolePresets.map((preset) => {
                        const Icon = presetIcons[preset];
                        return (
                          <Button
                            key={preset}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 rounded-lg bg-background px-2.5 text-[11px]"
                            disabled={busy || rolesLoading}
                            onClick={() => void applyStaffPreset(preset)}
                          >
                            <Icon
                              className="size-3.5 text-primary"
                              aria-hidden="true"
                            />
                            {t(presetLabels[preset])}
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_15rem]">
                    <label className="block space-y-1 text-sm">
                      <span>{t("Role")}</span>
                      <Select
                        id="staff-role-select"
                        aria-label={t("Role")}
                        required
                        aria-invalid={staffFieldError === "role"}
                        className={cn(
                          staffFieldError === "role" &&
                            "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive",
                        )}
                        value={staffDraft.accessRoleId}
                        onChange={(event) => {
                          if (staffFieldError === "role") setStaffFieldError(null);
                          setStaffDraft({
                            ...staffDraft,
                            accessRoleId: event.target.value,
                          });
                        }}
                      >
                        <option value="">{t("Choose a role")}</option>
                        {roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.name}
                          </option>
                        ))}
                      </Select>
                      {!rolesLoading && roles.length === 0 ? (
                        <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                          {t(
                            "Choose a preset above or create a role from the Roles tab.",
                          )}
                        </span>
                      ) : null}
                    </label>

                    <label className="block space-y-1 text-sm">
                      <span>{t("Access expires")}</span>
                      <Input
                        id="staff-expiry-input"
                        ref={staffExpiryInputRef}
                        aria-label={t("Access expires")}
                        type="datetime-local"
                        aria-invalid={staffFieldError === "expiry"}
                        className={cn(
                          staffFieldError === "expiry" &&
                            "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive",
                        )}
                        value={staffDraft.expiryLocal}
                        onChange={(event) => {
                          if (staffFieldError === "expiry") setStaffFieldError(null);
                          setStaffDraft({
                            ...staffDraft,
                            expiryLocal: event.target.value,
                          });
                        }}
                      />
                      <span className="block text-[11px] text-muted-foreground">
                        {t("Optional. Times are Africa/Cairo.")}
                      </span>
                    </label>
                  </div>

                  {staffRole ? (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <Badge
                        variant={
                          staffRole.bookingScope === "ASSIGNED"
                            ? "warning"
                            : "secondary"
                        }
                      >
                        {staffRole.bookingScope === "ASSIGNED"
                          ? t("Assigned bookings only")
                          : t("All workspace bookings")}
                      </Badge>
                      <span>
                        {staffRole.permissions.length === 1
                          ? t("1 permission")
                          : t("{count} permissions", {
                              count: staffRole.permissions.length,
                            })}
                      </span>
                    </div>
                  ) : null}
                </section>

                {staffDraft.id ? (
                  <section className="space-y-3 border-t border-border/70 pt-5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      {t("Account status")}
                    </p>
                    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 p-3 transition-colors hover:bg-muted/30">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={staffDraft.suspended}
                        onChange={(event) =>
                          setStaffDraft({
                            ...staffDraft,
                            suspended: event.target.checked,
                          })
                        }
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">
                          {t("Suspend this account")}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                          {t("Blocks sign-in until the account is reactivated.")}
                        </span>
                      </span>
                    </label>
                  </section>
                ) : (
                  <section className="space-y-3 border-t border-border/70 pt-5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      {t("Account setup")}
                    </p>

                    {staffIntent === "invite" ? (
                      <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                          <Mail className="size-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">
                            {t("Email invitation")}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                            {t(
                              "We will email a secure invitation link. They choose their password when they accept.",
                            )}
                          </span>
                        </span>
                      </div>
                    ) : (
                      <>
                        <fieldset className="grid gap-2 sm:grid-cols-2">
                          <legend className="sr-only">
                            {t("Account creation method")}
                          </legend>
                          {(["INVITE", "PASSWORD"] as const).map((method) => {
                            const selected = staffDraft.method === method;
                            const Icon = method === "INVITE" ? Mail : KeyRound;
                            return (
                              <label
                                key={method}
                                onClick={() => {
                                  if (method === "PASSWORD") {
                                    handleStaffMethodChange(method);
                                  }
                                }}
                                className={cn(
                                  "relative flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-primary/30",
                                  selected
                                    ? "border-primary/50 bg-primary/5"
                                    : "border-border/70 bg-background hover:bg-muted/30",
                                )}
                              >
                                <input
                                  type="radio"
                                  name="staff-creation-method"
                                  value={method}
                                  className="sr-only"
                                  checked={selected}
                                  onChange={() => handleStaffMethodChange(method)}
                                />
                                <span
                                  className={cn(
                                    "grid size-9 shrink-0 place-items-center rounded-lg",
                                    selected
                                      ? "bg-primary text-primary-foreground"
                                      : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  <Icon
                                    className="size-4"
                                    aria-hidden="true"
                                  />
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold">
                                    {method === "INVITE"
                                      ? t("Email invitation")
                                      : t("Temporary password")}
                                  </span>
                                  <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                                    {method === "INVITE"
                                      ? t("Send a secure link to join.")
                                      : t(
                                          "Create the account now and share a password.",
                                        )}
                                  </span>
                                </span>
                                {selected ? (
                                  <Check
                                    className="ms-auto size-4 shrink-0 text-primary"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </label>
                            );
                          })}
                        </fieldset>

                        {staffDraft.method === "PASSWORD" ? (
                          <div
                            ref={passwordSectionRef}
                            className="scroll-mt-4 pt-1 animate-in fade-in-50 duration-200"
                          >
                            <label className="block space-y-1 text-sm">
                              <span>{t("Temporary password")}</span>
                              <Input
                                id="staff-password-input"
                                ref={passwordInputRef}
                                aria-label={t("Temporary password")}
                                type="password"
                                autoComplete="new-password"
                                required
                                minLength={12}
                                maxLength={128}
                                aria-invalid={staffFieldError === "password"}
                                className={cn(
                                  staffFieldError === "password" &&
                                    "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive",
                                )}
                                value={staffDraft.temporaryPassword}
                                onChange={(event) => {
                                  if (staffFieldError === "password")
                                    setStaffFieldError(null);
                                  setStaffDraft({
                                    ...staffDraft,
                                    temporaryPassword: event.target.value,
                                  });
                                }}
                              />
                              <span className="block text-[11px] text-muted-foreground">
                                {t(
                                  "At least 12 characters. Email verification and a password change are required before work begins.",
                                )}
                              </span>
                            </label>
                          </div>
                        ) : null}
                      </>
                    )}
                  </section>
                )}

              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={closeStaffDialog}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={busy}
                >
                  {busy ? (
                    <LoaderCircle
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : null}
                  {staffDraft.id
                    ? t("Save account")
                    : staffIntent === "invite" || staffDraft.method === "INVITE"
                      ? t("Send invitation")
                      : t("Create account")}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </DialogRoot>

      <DialogRoot
        open={Boolean(roleDraft)}
        onOpenChange={(open) => {
          if (!open) closeRoleDialog();
        }}
      >
        <DialogContent
          className={roleImpact ? "max-w-2xl" : "max-w-5xl"}
        >
          <DialogHeader>
            <DialogTitle>
              {roleImpact
                ? t("Review role changes")
                : roleDraft?.id
                  ? t("Edit role")
                  : t("Create role")}
            </DialogTitle>
            <DialogDescription>
              {roleImpact
                ? t("Check the impact before saving this role.")
                : t(
                    "Choose what this role can see and do. Owners always keep control of users and roles.",
                  )}
            </DialogDescription>
          </DialogHeader>
          {roleDraft ? (
            <form onSubmit={(event) => void reviewRole(event)}>
              <DialogBody
                key={roleImpact ? "impact" : "permissions"}
                className="space-y-5"
              >
                {!roleImpact ? (
                  <>
                    <section className="space-y-3">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                        {t("Role details")}
                      </p>
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
                        <label className="block space-y-1 text-sm">
                          <span>{t("Role name")}</span>
                          <Input
                            aria-label={t("Role name")}
                            required
                            minLength={2}
                            maxLength={100}
                            value={roleDraft.name}
                            onChange={(event) => {
                              setRoleDraft({
                                ...roleDraft,
                                name: event.target.value,
                              });
                              setRoleImpact(null);
                            }}
                          />
                        </label>
                        <label className="block space-y-1 text-sm">
                          <span>{t("Description")}</span>
                          <textarea
                            aria-label={t("Description")}
                            maxLength={500}
                            rows={2}
                            value={roleDraft.description}
                            onChange={(event) => {
                              setRoleDraft({
                                ...roleDraft,
                                description: event.target.value,
                              });
                              setRoleImpact(null);
                            }}
                            className="flex min-h-20 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                            placeholder={t("What is this role for?")}
                          />
                        </label>
                      </div>

                      <fieldset className="space-y-2">
                        <legend className="text-sm font-medium">
                          {t("Booking access")}
                        </legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {(["ALL", "ASSIGNED"] as const).map((scope) => {
                            const selected = roleDraft.bookingScope === scope;
                            const Icon =
                              scope === "ALL" ? CalendarDays : Users;
                            return (
                              <label
                                key={scope}
                                className={cn(
                                  "relative flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-primary/30",
                                  selected
                                    ? "border-primary/50 bg-primary/5"
                                    : "border-border/70 bg-background hover:bg-muted/30",
                                )}
                              >
                                <input
                                  type="radio"
                                  name="role-booking-scope"
                                  value={scope}
                                  className="sr-only"
                                  checked={selected}
                                  onChange={() =>
                                    void requestScopeChange(scope)
                                  }
                                />
                                <span
                                  className={cn(
                                    "grid size-9 shrink-0 place-items-center rounded-lg",
                                    selected
                                      ? "bg-primary text-primary-foreground"
                                      : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  <Icon
                                    className="size-4"
                                    aria-hidden="true"
                                  />
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold">
                                    {scope === "ALL"
                                      ? t("All workspace bookings")
                                      : t("Assigned bookings only")}
                                  </span>
                                  <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                                    {scope === "ALL"
                                      ? t(
                                          "See every booking and company-wide totals.",
                                        )
                                      : t(
                                          "Only bookings assigned to this person.",
                                        )}
                                  </span>
                                </span>
                                {selected ? (
                                  <Check
                                    className="ms-auto size-4 shrink-0 text-primary"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </label>
                            );
                          })}
                        </div>
                        {roleDraft.bookingScope === "ASSIGNED" ? (
                          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] leading-5 text-amber-900 dark:text-amber-100">
                            {t(
                              "Only assigned bookings and related data are visible. Company-wide finance, wallets, and statements are unavailable.",
                            )}
                            {scopeRemoved.length > 0 ? (
                              <p className="mt-1 font-medium">
                                {t(
                                  "{count} permissions were removed by this scope and will be restored if you switch back before saving.",
                                  { count: scopeRemoved.length },
                                )}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </fieldset>
                    </section>

                    <div className="space-y-3 border-t border-border/70 pt-5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                          {t("Permissions")}
                        </p>
                      </div>

                      {/* Full Administrator Access Option Card */}
                      <div
                        className={cn(
                          "rounded-xl border p-3.5 sm:p-4 transition-all",
                          isAllPermissionsSelected
                            ? "border-primary/40 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent shadow-2xs"
                            : "border-border/80 bg-muted/20 hover:bg-muted/30",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div
                              className={cn(
                                "grid size-10 shrink-0 place-items-center rounded-xl transition-colors",
                                isAllPermissionsSelected
                                  ? "bg-primary text-primary-foreground shadow-xs"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              <ShieldCheck className="size-5" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-foreground">
                                  {t("Full Administrator Access")}
                                </span>
                                <span
                                  className={cn(
                                    "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase",
                                    isAllPermissionsSelected
                                      ? "bg-primary/20 text-primary border border-primary/30"
                                      : "bg-muted text-muted-foreground border border-border",
                                  )}
                                >
                                  {t("Access to everything")}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground mt-1 leading-relaxed max-w-xl">
                                {t(
                                  "Grant complete access to every module and feature in this workspace, just like an account administrator.",
                                )}
                              </p>
                            </div>
                          </div>
                          <label
                            className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5"
                            title={t("Full Administrator Access")}
                          >
                            <input
                              type="checkbox"
                              aria-label={t("Full Administrator Access")}
                              className="sr-only peer"
                              checked={isAllPermissionsSelected}
                              onChange={(e) => setAllPermissions(e.target.checked)}
                            />
                            <div className="w-11 h-6 bg-muted-foreground/20 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary shadow-xs"></div>
                          </label>
                        </div>
                      </div>

                      {/* Quick Presets */}
                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-muted/30 p-2.5">
                        <span className="inline-flex items-center gap-1.5 pe-1 text-[11px] font-medium text-muted-foreground">
                          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                          {t("Quick presets:")}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            "h-7 gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
                            isAllPermissionsSelected
                              ? "fp-selected-control hover:bg-primary/90 border-primary shadow-2xs font-semibold"
                              : "bg-background hover:bg-primary/5 hover:text-primary",
                          )}
                          disabled={busy}
                          onClick={() => applyRolePreset("FULL_ADMIN")}
                        >
                          <ShieldCheck className="size-3" aria-hidden="true" />
                          {t("Full Administrator")}
                        </Button>
                        {rolePresets.map((preset) => {
                          const Icon = presetIcons[preset];
                          return (
                            <Button
                              key={preset}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1.5 rounded-lg bg-background px-2.5 text-[11px] font-medium hover:bg-primary/5 hover:text-primary"
                              disabled={busy}
                              onClick={() => applyRolePreset(preset)}
                            >
                              <Icon className="size-3 text-muted-foreground" aria-hidden="true" />
                              {t(presetLabels[preset])}
                            </Button>
                          );
                        })}
                      </div>

                      <PermissionToolbar
                        search={permissionSearch}
                        selectedOnly={permissionSelectedOnly}
                        selectedCount={roleDraft.permissions.length}
                        totalCount={catalog.length}
                        onSearchChange={setPermissionSearch}
                        onSelectedOnlyChange={setPermissionSelectedOnly}
                        onSelectAll={() => setAllPermissions(true)}
                        onClearAll={() => setAllPermissions(false)}
                        allSelected={isAllPermissionsSelected}
                      />
                      <PermissionPicker
                        catalog={catalog}
                        selected={roleDraft.permissions}
                        bookingScope={roleDraft.bookingScope}
                        busy={busy}
                        search={permissionSearch}
                        selectedOnly={permissionSelectedOnly}
                        onSearchChange={setPermissionSearch}
                        onSelectedOnlyChange={setPermissionSelectedOnly}
                        onToggle={togglePermission}
                        onSetGroup={setGroupPermissions}
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-4">
                    <section className="rounded-xl border border-border/70 bg-muted/20 p-4">
                      <div className="grid grid-cols-3 gap-2 text-center">
                        {(
                          [
                            ["Affected users", roleImpact.affectedUsers],
                            [
                              "Pending invitations",
                              roleImpact.affectedInvitations,
                            ],
                            [
                              "Selected permissions",
                              roleImpact.permissions.length,
                            ],
                          ] as const
                        ).map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <p className="text-xl font-bold tabular-nums sm:text-2xl">
                              {value}
                            </p>
                            <p className="mt-0.5 text-[10px] font-medium leading-4 text-muted-foreground sm:text-[11px]">
                              {t(label)}
                            </p>
                          </div>
                        ))}
                      </div>
                      {roleImpact.affectedUsers > 0 ? (
                        <div className="mt-3 flex items-start gap-2 border-t border-border/70 pt-3 text-[11px] leading-4 text-muted-foreground">
                          <ShieldCheck
                            className="mt-0.5 size-3.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                          <span>
                            {t(
                              "Affected staff will be signed out so their updated access takes effect.",
                            )}
                          </span>
                        </div>
                      ) : null}
                    </section>

                    <section className="rounded-xl border border-border/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          {t("Permission changes")}
                        </h3>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {t("{count} selected", {
                            count: roleImpact.permissions.length,
                          })}
                        </span>
                      </div>
                      <div className="mt-3 space-y-3">
                        {(
                          [
                            [
                              "Permissions added",
                              roleImpact.added,
                              "success",
                            ],
                            [
                              "Permissions removed",
                              roleImpact.removed,
                              "destructive",
                            ],
                            [
                              "Required permissions included automatically",
                              roleImpact.dependenciesAdded,
                              "outline",
                            ],
                          ] as const
                        ).map(([label, keys, variant]) =>
                          keys.length > 0 ? (
                            <div key={label} className="space-y-1.5">
                              <p className="text-[11px] font-medium text-muted-foreground">
                                {t(label)}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {keys.map((key) => (
                                  <Badge
                                    key={key}
                                    variant={variant}
                                    className="whitespace-normal px-2 py-0.5 text-start text-[11px] font-normal leading-4"
                                  >
                                    {permissionLabel(key)}
                                  </Badge>
                                ))}
                              </div>
                            </div>
                          ) : null,
                        )}
                        {roleImpact.added.length === 0 &&
                        roleImpact.removed.length === 0 &&
                        roleImpact.dependenciesAdded.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t("No permission changes.")}
                          </p>
                        ) : null}
                      </div>
                    </section>

                    <div className="flex flex-col gap-2 rounded-xl border border-border/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-semibold">
                        {t("Booking access")}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {roleImpact.previousBookingScope &&
                        roleImpact.previousBookingScope !==
                          roleImpact.bookingScope ? (
                          <>
                            <Badge
                              variant="outline"
                              className="font-normal"
                            >
                              {t(
                                roleImpact.previousBookingScope === "ASSIGNED"
                                  ? "Assigned bookings only"
                                  : "All workspace bookings",
                              )}
                            </Badge>
                            <ArrowRight
                              className="size-3.5 text-muted-foreground rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </>
                        ) : null}
                        <Badge
                          variant={
                            roleImpact.bookingScope === "ASSIGNED"
                              ? "warning"
                              : "secondary"
                          }
                        >
                          {t(
                            roleImpact.bookingScope === "ASSIGNED"
                              ? "Assigned bookings only"
                              : "All workspace bookings",
                          )}
                        </Badge>
                      </div>
                    </div>
                  </div>
                )}

                {roleDialogError ? (
                  <FormAlert
                    variant="error"
                    title={t("Could not save this role")}
                    message={roleDialogError}
                  />
                ) : null}
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (roleImpact) setRoleImpact(null);
                    else closeRoleDialog();
                  }}
                >
                  {roleImpact ? t("Back to permissions") : t("Cancel")}
                </Button>
                {roleImpact ? (
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => void saveRole()}
                  >
                    {busy ? (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check className="size-4" aria-hidden="true" />
                    )}
                    {t("Save role")}
                  </Button>
                ) : (
                  <Button type="submit" disabled={busy}>
                    {busy ? (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    {t("Review changes")}
                  </Button>
                )}
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </DialogRoot>

      <DialogRoot
        open={switcherOpen}
        onOpenChange={(open) => {
          setSwitcherOpen(open);
          if (!open) setPartnerSearch("");
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Switch workspace")}</DialogTitle>
            <DialogDescription>
              {t(
                "Choose the platform team or a partner company to manage. Partner workspaces are limited to that company's staff, roles, and invitations.",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <SearchInput
                aria-label={t("Search partner companies")}
                className="ps-9"
                placeholder={t("Search partner companies")}
                value={partnerSearch}
                onValueChange={setPartnerSearch}
              />
            </div>
            {partnersError ? (
              <FormAlert
                variant="error"
                title={t("Partner companies could not be loaded")}
                message={partnersError}
                action={{
                  label: t("Retry"),
                  onClick: () => setPartnerRevision((value) => value + 1),
                }}
              />
            ) : null}
            <div className="max-h-[22rem] space-y-1 overflow-y-auto pe-1">
              <button
                type="button"
                onClick={() => selectWorkspace("")}
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-start text-sm transition-colors",
                  !selectedPartner
                    ? "border-primary/30 bg-primary/5"
                    : "border-transparent hover:bg-muted",
                )}
              >
                <Building2 className="size-4 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {t("Platform team")}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    {t("Full platform access")}
                  </span>
                </span>
                {!selectedPartner ? (
                  <Check className="size-4 text-primary" aria-hidden="true" />
                ) : null}
              </button>
              {partnersLoading ? (
                <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
                  <LoaderCircle
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  {t("Loading partner companies…")}
                </div>
              ) : partners.length > 0 ? (
                partners.map((partner) => {
                  const selected = selectedPartner === partner.id;
                  return (
                    <button
                      key={partner.id}
                      type="button"
                      onClick={() => selectWorkspace(partner.id)}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-start text-sm transition-colors",
                        selected
                          ? "border-primary/30 bg-primary/5"
                          : "border-transparent hover:bg-muted",
                      )}
                    >
                      <Building2
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {partner.displayName || partner.legalName}
                        </span>
                        {partner.displayName ? (
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {partner.legalName}
                          </span>
                        ) : null}
                      </span>
                      {selected ? (
                        <Check
                          className="size-4 text-primary"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })
              ) : (
                <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                  {t("No partner companies match your search.")}
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSwitcherOpen(false)}
            >
              {t("Cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      <DialogRoot
        open={Boolean(reassignTarget)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setReassignTarget(null);
            setReassignError("");
          }
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("Change invitation role")}</DialogTitle>
            <DialogDescription>
              {t(
                "Choose a new role for {name}. The invitation link stays the same and the new access applies when it is accepted.",
                { name: reassignTarget?.name ?? "" },
              )}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submitReassign(event)}>
            <DialogBody className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                  <MailPlus className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {reassignTarget?.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {reassignTarget?.email}
                  </span>
                </span>
                <span className="text-start">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    {t("Current role")}
                  </span>
                  <Badge variant="outline" className="mt-1 font-normal">
                    {reassignTarget?.accessRole.name}
                  </Badge>
                </span>
              </div>

              <label className="block space-y-1 text-sm">
                <span>{t("New role")}</span>
                <Select
                  aria-label={t("New role")}
                  required
                  value={reassignRoleId}
                  onChange={(event) => setReassignRoleId(event.target.value)}
                >
                  <option value="">{t("Choose a role")}</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </label>

              {reassignRole ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                  <Badge
                    variant={
                      reassignRole.bookingScope === "ASSIGNED"
                        ? "warning"
                        : "secondary"
                    }
                  >
                    {reassignRole.bookingScope === "ASSIGNED"
                      ? t("Assigned bookings only")
                      : t("All workspace bookings")}
                  </Badge>
                  <span>
                    {reassignRole.permissions.length === 1
                      ? t("1 permission")
                      : t("{count} permissions", {
                          count: reassignRole.permissions.length,
                        })}
                  </span>
                </div>
              ) : null}

              {reassignError ? (
                <FormAlert
                  variant="error"
                  title={t("Could not update the invitation")}
                  message={reassignError}
                />
              ) : null}
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setReassignTarget(null);
                  setReassignError("");
                }}
              >
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={busy || !reassignRoleId}>
                {busy ? (
                  <LoaderCircle
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                {t("Update role")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      <RolePreviewSheet
        role={rolePreview}
        catalog={catalog}
        busy={busy}
        onClose={() => setRolePreview(null)}
        onEdit={(role) => {
          setRolePreview(null);
          openRole(role);
        }}
        onDuplicate={(role) => duplicateRole(role)}
        onDelete={(role) => void deleteRole(role)}
        onViewMembers={viewRoleMembers}
      />

      {/* Password Reset Link Generated Dialog */}
      <DialogRoot
        open={Boolean(resetResult)}
        onOpenChange={(open) => {
          if (!open) {
            setResetResult(null);
            setCopiedResetUrl(false);
          }
        }}
      >
        <DialogContent>
          <div className="space-y-4 py-2">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <KeyRound className="size-5 text-amber-600" />
                <T source={"Password Reset Link Generated"} />
              </DialogTitle>
              <DialogDescription>
                {resetResult
                  ? t("A secure one-time password reset link has been created for {name} ({email}).", {
                      name: resetResult.name,
                      email: resetResult.email,
                    })
                  : ""}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2.5">
                <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
                <span><T source={"Single-use cryptographic token. Valid for 60 minutes."} /></span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground"><T source={"Password Reset Link"} /></label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={resetResult?.resetUrl ?? ""}
                    className="font-mono text-xs h-10 bg-background selection:bg-primary/20"
                  />
                  <Button
                    type="button"
                    onClick={() => {
                      if (resetResult?.resetUrl) {
                        void navigator.clipboard.writeText(resetResult.resetUrl);
                        setCopiedResetUrl(true);
                        setTimeout(() => setCopiedResetUrl(false), 2000);
                      }
                    }}
                    className="gap-1.5 px-3 h-10 text-xs font-semibold shrink-0"
                  >
                    {copiedResetUrl ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                    <span>{copiedResetUrl ? <T source={"Copied!"} /> : <T source={"Copy Link"} />}</span>
                  </Button>
                </div>
              </div>

              <div className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground space-y-1">
                <p>• <T source={"Share this link directly with the partner so they can create or update their password."} /></p>
                <p>• <T source={"For security, all existing active login sessions for this account have been terminated."} /></p>
              </div>
            </DialogBody>

            <DialogFooter className="flex items-center justify-between sm:justify-between pt-2">
              {resetResult?.resetUrl ? (
                <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
                  <a href={resetResult.resetUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" />
                    <span><T source={"Open in new tab"} /></span>
                  </a>
                </Button>
              ) : <div />}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setResetResult(null);
                  setCopiedResetUrl(false);
                }}
              >
                <T source={"Done"} />
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}

function StatusBadge({ state }: Readonly<{ state: ReturnType<typeof staffState> }>) {
  const t = useT();
  const tone = staffStateTone(state);
  return (
    <Badge variant={tone} className="gap-1.5 font-medium text-xs px-2.5 py-0.5 rounded-lg">
      <span
        className={cn(
          "size-1.5 rounded-full shrink-0",
          tone === "success" && "bg-emerald-500",
          tone === "warning" && "bg-amber-500",
          tone === "destructive" && "bg-rose-500",
          tone === "secondary" && "bg-muted-foreground",
        )}
        aria-hidden="true"
      />
      <span>{t(state)}</span>
    </Badge>
  );
}

function UserRowActions({
  user,
  busy,
  compact = false,
  onEdit,
  onReset,
  onToggleSuspension,
}: Readonly<{
  user: Staff;
  busy: boolean;
  compact?: boolean;
  onEdit: () => void;
  onReset: () => void;
  onToggleSuspension?: () => void;
}>) {
  const t = useT();
  function copyEmail() {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      toast.error(t("Select and copy the email address."));
      return;
    }
    void navigator.clipboard
      .writeText(user.email)
      .then(() => toast.success(t("Email address copied.")))
      .catch(() => toast.error(t("Select and copy the email address.")));
  }

  const isOwner = !user.accessRole;
  const isSuspended = Boolean(user.suspendedAt);

  return (
    <div className={cn("flex items-center gap-1.5", compact ? "justify-start" : "justify-end h-8")}>
      {isOwner ? (
        <span
          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border/70 bg-muted/20 px-2.5 text-xs font-medium text-muted-foreground shadow-2xs select-none"
          title={t("Owner access is protected")}
        >
          <LockKeyhole className="size-3 text-muted-foreground/70" aria-hidden="true" />
          <span>{t("Protected")}</span>
        </span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(
            "h-7 rounded-lg border border-border/70 px-2.5 text-xs font-medium shadow-2xs transition-all hover:border-primary/50 hover:bg-primary/5 hover:text-primary cursor-pointer",
            compact && "h-7 px-2 text-[11px]",
          )}
          onClick={onEdit}
        >
          <Pencil className="size-3 me-1 text-muted-foreground" aria-hidden="true" />
          <span>{t("Edit")}</span>
        </Button>
      )}

      <ActionMenu
        heading={t("Account actions")}
        trigger={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            aria-label={t("More actions for {name}", { name: user.name })}
            disabled={busy}
          >
            <MoreHorizontal className="size-3.5" aria-hidden="true" />
          </Button>
        }
      >
        <ActionMenuItem
          disabled={busy}
          onSelect={onReset}
          className="gap-2 text-xs"
        >
          <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          {t("Generate Password Link")}
        </ActionMenuItem>

        {!isOwner && onToggleSuspension && (
          <ActionMenuItem
            disabled={busy}
            onSelect={onToggleSuspension}
            className={cn("gap-2 text-xs", isSuspended ? "text-emerald-600 focus:text-emerald-700" : "text-destructive focus:text-destructive")}
          >
            {isSuspended ? (
              <>
                <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                <span>{t("Activate account")}</span>
              </>
            ) : (
              <>
                <Ban className="size-3.5" aria-hidden="true" />
                <span>{t("Deactivate account")}</span>
              </>
            )}
          </ActionMenuItem>
        )}

        <ActionMenuSeparator />

        <ActionMenuItem disabled={busy} onSelect={copyEmail} className="gap-2 text-xs">
          <Copy className="size-3.5" aria-hidden="true" />
          {t("Copy email address")}
        </ActionMenuItem>
      </ActionMenu>
    </div>
  );
}

function UserTableSkeleton() {
  return (
    <>
      {[0, 1, 2, 3].map((item) => (
        <tr key={item} className="border-t border-border/60">
          <td className="px-4 py-3">
            <div className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-full" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="mt-1.5 h-3 w-full" />
              </div>
            </div>
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-6 w-24 rounded-full" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-6 w-20 rounded-full" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-3 w-28" />
          </td>
          <td className="px-4 py-3">
            <Skeleton className="h-8 w-24" />
          </td>
        </tr>
      ))}
    </>
  );
}

function EmptyPanel({
  icon: Icon,
  title,
  description,
  action,
}: Readonly<{
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}>) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center sm:py-12">
      <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
        <Icon className="size-6" aria-hidden="true" />
      </div>
      <h2 className="mt-3 text-sm font-semibold">{title}</h2>
      <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
