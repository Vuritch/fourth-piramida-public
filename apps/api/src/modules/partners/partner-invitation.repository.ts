import type { PartnerCompanyStatus } from "./partner.repository.js";
import type { QueuedMail } from "../../mail.js";

export const partnerInvitationStatuses = [
  "PENDING",
  "ACCEPTED",
  "REVOKED",
  "EXPIRED",
] as const;

export type PartnerInvitationStatus =
  (typeof partnerInvitationStatuses)[number];

export type PartnerInvitationRecord = Readonly<{
  id: string;
  partnerCompanyId: string;
  email: string;
  name: string;
  tokenHash: string;
  status: PartnerInvitationStatus;
  expiresAt: Date;
  createdByUserId: string;
  acceptedByUserId: string | null;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type CreatePartnerInvitationRecord = Readonly<{
  partnerCompanyId: string;
  email: string;
  name: string;
  tokenHash: string;
  expiresAt: Date;
  createdByUserId: string;
}>;

export interface PartnerInvitationRepository {
  getPartnerStatus(
    partnerCompanyId: string,
  ): Promise<PartnerCompanyStatus | null>;

  findExistingUserByEmail(
    email: string,
  ): Promise<Readonly<{ id: string; email: string }> | null>;

  expirePending(
    partnerCompanyId: string,
    now: Date,
  ): Promise<void>;

  findPending(
    partnerCompanyId: string,
    email: string,
  ): Promise<PartnerInvitationRecord | null>;

  listForPartner(
    partnerCompanyId: string,
  ): Promise<readonly PartnerInvitationRecord[]>;

  create(
    input: CreatePartnerInvitationRecord,
    mail?: QueuedMail,
  ): Promise<PartnerInvitationRecord>;

  findByIdForPartner(
    partnerCompanyId: string,
    invitationId: string,
  ): Promise<PartnerInvitationRecord | null>;

  revoke(
    invitationId: string,
    revokedAt: Date,
  ): Promise<PartnerInvitationRecord>;
}
