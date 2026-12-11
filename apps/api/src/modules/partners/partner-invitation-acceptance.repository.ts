import type {
  PartnerCompanyStatus,
} from "./partner.repository.js";
import type {
  PartnerInvitationStatus,
} from "./partner-invitation.repository.js";

export type InvitationAcceptanceView = Readonly<{
  invitationId: string;
  email: string;
  name: string;
  expiresAt: Date;
  partnerCompany: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    status: PartnerCompanyStatus;
  }>;
}>;

export type InvitationInspectionResult =
  | Readonly<{
      kind: "AVAILABLE";
      invitation: InvitationAcceptanceView;
    }>
  | Readonly<{
      kind: "NOT_FOUND";
    }>
  | Readonly<{
      kind: "UNAVAILABLE";
      status: PartnerInvitationStatus;
    }>
  | Readonly<{
      kind: "EXPIRED";
    }>
  | Readonly<{
      kind: "PARTNER_BLOCKED";
      status: PartnerCompanyStatus;
    }>;

export type InvitationAcceptanceResult =
  | Readonly<{
      kind: "ACCEPTED";
      user: Readonly<{
        id: string;
        email: string;
        name: string;
        partnerCompanyId: string;
      }>;
    }>
  | Readonly<{
      kind: "NOT_FOUND";
    }>
  | Readonly<{
      kind: "UNAVAILABLE";
      status: PartnerInvitationStatus;
    }>
  | Readonly<{
      kind: "EXPIRED";
    }>
  | Readonly<{
      kind: "PARTNER_BLOCKED";
      status: PartnerCompanyStatus;
    }>
  | Readonly<{
      kind: "USER_EXISTS";
    }>;

export type AcceptInvitationInput = Readonly<{
  tokenHash: string;
  passwordHash: string;
  acceptedAt: Date;
}>;

export interface PartnerInvitationAcceptanceRepository {
  inspect(
    tokenHash: string,
    now: Date,
  ): Promise<InvitationInspectionResult>;

  accept(
    input: AcceptInvitationInput,
  ): Promise<InvitationAcceptanceResult>;
}
