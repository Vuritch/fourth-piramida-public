import { database } from "../../database.js";

import type {
  PartnerCompanyStatus,
} from "./partner.repository.js";
import type {
  InvitationAcceptanceResult,
  InvitationAcceptanceView,
  InvitationInspectionResult,
  PartnerInvitationAcceptanceRepository,
  AcceptInvitationInput,
} from "./partner-invitation-acceptance.repository.js";

const acceptablePartnerStatuses: readonly PartnerCompanyStatus[] = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
];

type InvitationWithPartner = Readonly<{
  id: string;
  email: string;
  name: string;
  status: string;
  expiresAt: Date;
  partnerCompany: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    status: string;
  }>;
}>;

function toAcceptanceView(
  invitation: InvitationWithPartner,
): InvitationAcceptanceView {
  return {
    invitationId: invitation.id,
    email: invitation.email,
    name: invitation.name,
    expiresAt: invitation.expiresAt,
    partnerCompany: {
      id: invitation.partnerCompany.id,
      legalName: invitation.partnerCompany.legalName,
      displayName: invitation.partnerCompany.displayName,
      status: invitation.partnerCompany.status as PartnerCompanyStatus,
    },
  };
}

export class PrismaPartnerInvitationAcceptanceRepository
  implements PartnerInvitationAcceptanceRepository
{
  async inspect(
    tokenHash: string,
    now: Date,
  ): Promise<InvitationInspectionResult> {
    return database.$transaction(async (transaction) => {
      const invitation = await transaction.partnerInvitation.findUnique({
        where: {
          tokenHash,
        },
        include: {
          partnerCompany: {
            select: {
              id: true,
              legalName: true,
              displayName: true,
              status: true,
            },
          },
        },
      });

      if (!invitation) {
        return {
          kind: "NOT_FOUND",
        };
      }

      if (invitation.status !== "PENDING") {
        return {
          kind: "UNAVAILABLE",
          status: invitation.status,
        };
      }

      if (invitation.expiresAt <= now) {
        await transaction.partnerInvitation.update({
          where: {
            id: invitation.id,
          },
          data: {
            status: "EXPIRED",
          },
        });

        return {
          kind: "EXPIRED",
        };
      }

      const partnerStatus =
        invitation.partnerCompany.status as PartnerCompanyStatus;

      if (!acceptablePartnerStatuses.includes(partnerStatus)) {
        return {
          kind: "PARTNER_BLOCKED",
          status: partnerStatus,
        };
      }

      return {
        kind: "AVAILABLE",
        invitation: toAcceptanceView(invitation),
      };
    });
  }

  async accept(
    input: AcceptInvitationInput,
  ): Promise<InvitationAcceptanceResult> {
    return database.$transaction(async (transaction) => {
      const invitation = await transaction.partnerInvitation.findUnique({
        where: {
          tokenHash: input.tokenHash,
        },
        include: {
          partnerCompany: {
            select: {
              id: true,
              legalName: true,
              displayName: true,
              status: true,
            },
          },
        },
      });

      if (!invitation) {
        return {
          kind: "NOT_FOUND",
        };
      }

      if (invitation.status !== "PENDING") {
        return {
          kind: "UNAVAILABLE",
          status: invitation.status,
        };
      }

      if (invitation.expiresAt <= input.acceptedAt) {
        await transaction.partnerInvitation.update({
          where: {
            id: invitation.id,
          },
          data: {
            status: "EXPIRED",
          },
        });

        return {
          kind: "EXPIRED",
        };
      }

      const partnerStatus =
        invitation.partnerCompany.status as PartnerCompanyStatus;

      if (!acceptablePartnerStatuses.includes(partnerStatus)) {
        return {
          kind: "PARTNER_BLOCKED",
          status: partnerStatus,
        };
      }

      const existingUser = await transaction.user.findUnique({
        where: {
          email: invitation.email,
        },
        select: {
          id: true,
        },
      });

      if (existingUser) {
        return {
          kind: "USER_EXISTS",
        };
      }

      const user = await transaction.user.create({
        data: {
          email: invitation.email,
          name: invitation.name,
          emailVerified: false,
          role: "PARTNER_ADMIN",
          partnerCompanyId: invitation.partnerCompanyId,
        },
        select: {
          id: true,
          email: true,
          name: true,
          partnerCompanyId: true,
        },
      });

      if (!user.partnerCompanyId) {
        throw new Error(
          "Partner Admin creation failed to preserve partner company linkage.",
        );
      }

      await transaction.account.create({
        data: {
          accountId: user.id,
          providerId: "credential",
          userId: user.id,
          password: input.passwordHash,
        },
      });

      await transaction.partnerInvitation.update({
        where: {
          id: invitation.id,
        },
        data: {
          status: "ACCEPTED",
          acceptedByUserId: user.id,
          acceptedAt: input.acceptedAt,
        },
      });

      return {
        kind: "ACCEPTED",
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          partnerCompanyId: user.partnerCompanyId,
        },
      };
    });
  }
}
