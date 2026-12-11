"use client";

import {
  Copy,
  Eye,
  KeyRound,
  Mail,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

import { useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ActionMenu,
  ActionMenuItem,
  ActionMenuSeparator,
} from "@/components/ui/action-menu";

import type { Role } from "./types";

type RoleActionsProps = Readonly<{
  role: Role;
  busy: boolean;
  onPreview: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onViewMembers: () => void;
}>;

function RoleActions({
  role,
  busy,
  onPreview,
  onEdit,
  onDuplicate,
  onDelete,
  onViewMembers,
}: RoleActionsProps) {
  const t = useT();
  const members = role._count?.users ?? 0;
  const invitations = role._count?.invitations ?? 0;
  const deleteBlocked = members > 0 || invitations > 0;

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 rounded-lg px-2.5 text-xs font-medium"
        onClick={onEdit}
      >
        <Pencil className="size-3.5" aria-hidden="true" />
        {t("Edit")}
      </Button>
      <ActionMenu
        heading={t("Role actions")}
        trigger={
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 rounded-lg"
            aria-label={t("More actions for {role}", { role: role.name })}
            disabled={busy}
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        }
      >
        <ActionMenuItem disabled={busy} onSelect={onPreview}>
          <Eye className="size-4" aria-hidden="true" />
          {t("Preview access")}
        </ActionMenuItem>
        {members > 0 ? (
          <ActionMenuItem disabled={busy} onSelect={onViewMembers}>
            <Users className="size-4" aria-hidden="true" />
            {t("View members")}
          </ActionMenuItem>
        ) : null}
        <ActionMenuItem disabled={busy} onSelect={onDuplicate}>
          <Copy className="size-4" aria-hidden="true" />
          {t("Duplicate role")}
        </ActionMenuItem>
        <ActionMenuSeparator />
        <ActionMenuItem
          disabled={busy || deleteBlocked}
          onSelect={onDelete}
          title={
            deleteBlocked
              ? t("Reassign members and cancel pending invitations first.")
              : undefined
          }
          className="text-destructive data-[highlighted]:bg-destructive/10"
        >
          <Trash2 className="size-4" aria-hidden="true" />
          <span className="min-w-0">
            {t("Delete role")}
            {deleteBlocked ? (
              <span className="block text-[10px] font-normal text-muted-foreground">
                {t("Reassign members first")}
              </span>
            ) : null}
          </span>
        </ActionMenuItem>
      </ActionMenu>
    </div>
  );
}

export function RoleTable({
  roles,
  busy,
  onPreview,
  onEdit,
  onDuplicate,
  onDelete,
  onViewMembers,
}: Readonly<{
  roles: readonly Role[];
  busy: boolean;
  onPreview: (role: Role) => void;
  onEdit: (role: Role) => void;
  onDuplicate: (role: Role) => void;
  onDelete: (role: Role) => void;
  onViewMembers: (role: Role) => void;
}>) {
  const t = useT();

  return (
    <div>
      <div className="hidden md:block">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-16 sm:top-[4.5rem] z-20 text-[11px] uppercase tracking-wider text-muted-foreground select-none">
            <tr>
              {["Role", "Access", "Team", "Permissions", "Actions"].map(
                (label) => (
                  <th
                    key={label}
                    scope="col"
                    className="sticky top-16 sm:top-[4.5rem] z-20 px-4 py-3 text-start font-semibold last:text-end border-b border-border/80 bg-card/95 backdrop-blur-md shadow-2xs"
                  >
                    {t(label)}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-border/60 [&_tr:last-child_td]:border-b-0">
            {roles.map((role) => {
              const members = role._count?.users ?? 0;
              const invitations = role._count?.invitations ?? 0;
              return (
                <tr
                  key={role.id}
                  className="border-t border-border/60 transition-colors hover:bg-muted/30"
                >
                  <td className="max-w-[22rem] px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400 shadow-2xs">
                        <ShieldCheck className="size-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{role.name}</p>
                        {role.description ? (
                          <p className="truncate text-xs text-muted-foreground">
                            {role.description}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        role.bookingScope === "ASSIGNED"
                          ? "warning"
                          : "secondary"
                      }
                      className="font-medium text-xs"
                    >
                      {role.bookingScope === "ASSIGNED"
                        ? t("Assigned bookings only")
                        : t("All workspace bookings")}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <Users className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                      <span>
                        {members === 1
                          ? t("1 member")
                          : t("{count} members", { count: members })}
                      </span>
                    </div>
                    {invitations > 0 ? (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        <Mail className="size-2.5 shrink-0" aria-hidden="true" />
                        {invitations === 1
                          ? t("1 pending invite")
                          : t("{count} pending invites", {
                              count: invitations,
                            })}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground">
                      <KeyRound className="size-3 text-primary shrink-0" aria-hidden="true" />
                      {role.permissions.length}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-end">
                    <RoleActions
                      role={role}
                      busy={busy}
                      onPreview={() => onPreview(role)}
                      onEdit={() => onEdit(role)}
                      onDuplicate={() => onDuplicate(role)}
                      onDelete={() => onDelete(role)}
                      onViewMembers={() => onViewMembers(role)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-border/60 md:hidden">
        {roles.map((role) => {
          const members = role._count?.users ?? 0;
          const invitations = role._count?.invitations ?? 0;
          return (
            <article key={role.id} className="min-w-0 p-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400 shadow-2xs">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{role.name}</p>
                  {role.description ? (
                    <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                      {role.description}
                    </p>
                  ) : null}
                </div>
                <RoleActions
                  role={role}
                  busy={busy}
                  onPreview={() => onPreview(role)}
                  onEdit={() => onEdit(role)}
                  onDuplicate={() => onDuplicate(role)}
                  onDelete={() => onDelete(role)}
                  onViewMembers={() => onViewMembers(role)}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={
                    role.bookingScope === "ASSIGNED"
                      ? "warning"
                      : "secondary"
                  }
                  className="font-medium text-xs"
                >
                  {role.bookingScope === "ASSIGNED"
                    ? t("Assigned bookings only")
                    : t("All workspace bookings")}
                </Badge>
                <Badge variant="outline" className="gap-1 font-medium text-xs">
                  <Users className="size-3 text-muted-foreground" aria-hidden="true" />
                  {members === 1
                    ? t("1 member")
                    : t("{count} members", { count: members })}
                </Badge>
                <Badge variant="outline" className="gap-1 font-medium text-xs">
                  <KeyRound className="size-3 text-muted-foreground" aria-hidden="true" />
                  {role.permissions.length === 1
                    ? t("1 permission")
                    : t("{count} permissions", {
                        count: role.permissions.length,
                      })}
                </Badge>
                {invitations > 0 ? (
                  <Badge variant="warning" className="gap-1 font-medium text-xs">
                    <Mail className="size-3" aria-hidden="true" />
                    {invitations === 1
                      ? t("1 pending invite")
                      : t("{count} pending invites", {
                          count: invitations,
                        })}
                  </Badge>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
