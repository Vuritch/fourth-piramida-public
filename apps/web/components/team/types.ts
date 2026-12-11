import type { BookingScope } from "@fourth-piramida/access";

export type Role = {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  bookingScope: BookingScope;
  version: number;
  _count?: { users: number; invitations: number };
};

export type Staff = {
  id: string;
  name: string;
  email: string;
  role?: string;
  accessRole: { id: string; name: string } | null;
  suspendedAt: string | null;
  accessExpiresAt: string | null;
  emailVerified: boolean;
  mustChangePassword: boolean;
};

export type Invitation = {
  id: string;
  name: string;
  email: string;
  status: "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED" | string;
  expiresAt: string;
  accessExpiresAt: string | null;
  accessRole: { id: string; name: string };
  createdAt?: string;
};

export type Page<T> = {
  items: T[];
  nextCursor: string | null;
  total?: number;
};

export type Impact = {
  permissions: string[];
  dependenciesAdded: string[];
  added: string[];
  removed: string[];
  previousBookingScope: string | null;
  bookingScope: string;
  affectedUsers: number;
  affectedInvitations: number;
  version: number | null;
};

export type RoleDraft = {
  id?: string;
  name: string;
  description: string;
  permissions: string[];
  bookingScope: BookingScope;
  expectedVersion?: number;
};

export type StaffDraft = {
  id?: string;
  name: string;
  email: string;
  accessRoleId: string;
  expiryLocal: string;
  suspended: boolean;
  method: "INVITE" | "PASSWORD";
  temporaryPassword: string;
};

export type StaffState =
  | "Active"
  | "Setup pending"
  | "Expiring soon"
  | "Expired"
  | "Suspended";

export type BadgeTone =
  | "default"
  | "secondary"
  | "outline"
  | "success"
  | "warning"
  | "destructive";

const sevenDays = 7 * 24 * 60 * 60 * 1000;

export function staffState(user: Staff): StaffState {
  if (user.suspendedAt) return "Suspended";
  if (user.accessExpiresAt && Date.parse(user.accessExpiresAt) <= Date.now())
    return "Expired";
  if (!user.emailVerified || user.mustChangePassword) return "Setup pending";
  if (
    user.accessExpiresAt &&
    Date.parse(user.accessExpiresAt) <= Date.now() + sevenDays
  )
    return "Expiring soon";
  return "Active";
}

export function staffStateTone(state: StaffState): BadgeTone {
  switch (state) {
    case "Active":
      return "success";
    case "Setup pending":
    case "Expiring soon":
      return "warning";
    case "Expired":
    case "Suspended":
      return "destructive";
  }
}

export function invitationTone(status: string): BadgeTone {
  switch (status) {
    case "PENDING":
      return "warning";
    case "ACCEPTED":
      return "success";
    case "EXPIRED":
    case "REVOKED":
      return "destructive";
    default:
      return "outline";
  }
}

export function isExpiringSoon(value: string | null) {
  if (!value) return false;
  const time = Date.parse(value);
  return time > Date.now() && time <= Date.now() + sevenDays;
}
