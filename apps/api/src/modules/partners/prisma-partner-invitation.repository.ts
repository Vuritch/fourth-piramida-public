import { database } from "../../database.js";
import type { QueuedMail } from "../../mail.js";

import type { PartnerCompanyStatus } from "./partner.repository.js";
import type {
  CreatePartnerInvitationRecord,
  PartnerInvitationRecord,
  PartnerInvitationRepository,
  PartnerInvitationStatus,
} from "./partner-invitation.repository.js";

function mapInvitation(
  record: Readonly<{
    id: string;
    partnerCompanyId: string;
    email: string;
    name: string;
    tokenHash: string;
    status: string;
    expiresAt: Date;
    createdByUserId: string;
    acceptedByUserId: string | null;
    acceptedAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>,
): PartnerInvitationRecord {
  return {
    id: record.id,
    partnerCompanyId: record.partnerCompanyId,
    email: record.email,
    name: record.name,
    tokenHash: record.tokenHash,
    status: record.status as PartnerInvitationStatus,
    expiresAt: record.expiresAt,
    createdByUserId: record.createdByUserId,
    acceptedByUserId: record.acceptedByUserId,
    acceptedAt: record.acceptedAt,
    revokedAt: record.revokedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class PrismaPartnerInvitationRepository
  implements PartnerInvitationRepository
{
  async getPartnerStatus(
    partnerCompanyId: string,
  ): Promise<PartnerCompanyStatus | null> {
    const partner = await database.partnerCompany.findUnique({
      where: {
        id: partnerCompanyId,
      },
      select: {
        status: true,
      },
    });

    return partner?.status as PartnerCompanyStatus | undefined ?? null;
  }

  async findExistingUserByEmail(
    email: string,
  ): Promise<Readonly<{ id: string; email: string }> | null> {
    return database.user.findUnique({
      where: {
        email,
      },
      select: {
        id: true,
        email: true,
      },
    });
  }

  async expirePending(
    partnerCompanyId: string,
    now: Date,
  ): Promise<void> {
    await database.partnerInvitation.updateMany({
      where: {
        partnerCompanyId,
        status: "PENDING",
        expiresAt: {
          lte: now,
        },
      },
      data: {
        status: "EXPIRED",
      },
    });
  }

  async findPending(
    partnerCompanyId: string,
    email: string,
  ): Promise<PartnerInvitationRecord | null> {
    const invitation = await database.partnerInvitation.findFirst({
      where: {
        partnerCompanyId,
        email,
        status: "PENDING",
      },
    });

    return invitation ? mapInvitation(invitation) : null;
  }

  async listForPartner(
    partnerCompanyId: string,
  ): Promise<readonly PartnerInvitationRecord[]> {
    const invitations = await database.partnerInvitation.findMany({
      where: {
        partnerCompanyId,
      },
      orderBy: [
        {
          createdAt: "desc",
        },
        {
          email: "asc",
        },
      ],
    });

    return invitations.map(mapInvitation);
  }

  async create(
    input: CreatePartnerInvitationRecord,
    mail?: QueuedMail,
  ): Promise<PartnerInvitationRecord> {
    const invitation = await database.$transaction(async (tx) => {
      const record = await tx.partnerInvitation.create({
      data: {
        partnerCompanyId: input.partnerCompanyId,
        email: input.email,
        name: input.name,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        createdByUserId: input.createdByUserId,
      },
      });
      if (mail) await tx.outboundMail.create({ data: mail });
      await tx.administrativeAuditEvent.create({ data: { actorId: input.createdByUserId,
        partnerCompanyId: input.partnerCompanyId, category: "SECURITY", entityType: "PARTNER_INVITATION", entityId: record.id,
        action: "PARTNER_INVITATION_CREATED" } });
      return record;
    });

    return mapInvitation(invitation);
  }

  async findByIdForPartner(
    partnerCompanyId: string,
    invitationId: string,
  ): Promise<PartnerInvitationRecord | null> {
    const invitation = await database.partnerInvitation.findFirst({
      where: {
        id: invitationId,
        partnerCompanyId,
      },
    });

    return invitation ? mapInvitation(invitation) : null;
  }

  async revoke(
    invitationId: string,
    revokedAt: Date,
  ): Promise<PartnerInvitationRecord> {
    const invitation = await database.partnerInvitation.update({
      where: {
        id: invitationId,
      },
      data: {
        status: "REVOKED",
        revokedAt,
      },
    });

    return mapInvitation(invitation);
  }
}
