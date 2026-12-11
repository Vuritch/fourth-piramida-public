import { createHash, randomBytes } from "node:crypto";
import type { QueuedMail } from "../../mail.js";

import type { PartnerCompanyStatus } from "./partner.repository.js";
import type {
  PartnerInvitationRecord,
  PartnerInvitationRepository,
} from "./partner-invitation.repository.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const inviteablePartnerStatuses: readonly PartnerCompanyStatus[] = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
];

export type PartnerInvitationView = Readonly<{
  id: string;
  partnerCompanyId: string;
  email: string;
  name: string;
  status: PartnerInvitationRecord["status"];
  expiresAt: string;
  createdByUserId: string;
  acceptedByUserId: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type CreatedPartnerInvitation = Readonly<{
  invitation: PartnerInvitationView;
  token: string;
}>;

export class PartnerInvitationPartnerNotFoundError extends Error {
  constructor() {
    super("Partner company was not found.");
    this.name = "PartnerInvitationPartnerNotFoundError";
  }
}

export class PartnerInvitationPartnerStateError extends Error {
  constructor(status: PartnerCompanyStatus) {
    super(
      `Partner invitations cannot be created while the company is ${status}.`,
    );
    this.name = "PartnerInvitationPartnerStateError";
  }
}

export class PartnerInvitationExistingUserError extends Error {
  constructor() {
    super("A user account already exists for this email address.");
    this.name = "PartnerInvitationExistingUserError";
  }
}

export class PartnerInvitationAlreadyPendingError extends Error {
  constructor() {
    super("A pending invitation already exists for this partner and email.");
    this.name = "PartnerInvitationAlreadyPendingError";
  }
}

export class PartnerInvitationNotFoundError extends Error {
  constructor() {
    super("Partner invitation was not found.");
    this.name = "PartnerInvitationNotFoundError";
  }
}

export class PartnerInvitationStateError extends Error {
  constructor(status: PartnerInvitationRecord["status"]) {
    super(`Only pending invitations can be revoked. Current status: ${status}.`);
    this.name = "PartnerInvitationStateError";
  }
}

function toView(
  invitation: PartnerInvitationRecord,
): PartnerInvitationView {
  return {
    id: invitation.id,
    partnerCompanyId: invitation.partnerCompanyId,
    email: invitation.email,
    name: invitation.name,
    status: invitation.status,
    expiresAt: invitation.expiresAt.toISOString(),
    createdByUserId: invitation.createdByUserId,
    acceptedByUserId: invitation.acceptedByUserId,
    acceptedAt: invitation.acceptedAt?.toISOString() ?? null,
    revokedAt: invitation.revokedAt?.toISOString() ?? null,
    createdAt: invitation.createdAt.toISOString(),
    updatedAt: invitation.updatedAt.toISOString(),
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function createToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export class PartnerInvitationService {
  constructor(
    private readonly repository: PartnerInvitationRepository,
  ) {}

  async list(
    partnerCompanyId: string,
  ): Promise<readonly PartnerInvitationView[]> {
    const status = await this.repository.getPartnerStatus(partnerCompanyId);

    if (!status) {
      throw new PartnerInvitationPartnerNotFoundError();
    }

    await this.repository.expirePending(partnerCompanyId, new Date());

    const invitations = await this.repository.listForPartner(
      partnerCompanyId,
    );

    return invitations.map(toView);
  }

  async create(
    partnerCompanyId: string,
    input: Readonly<{
      email: string;
      name: string;
      createdByUserId: string;
      resend?: boolean | undefined;
      prepareMail?: (token: string, email: string, expiresAt: Date) => Promise<QueuedMail>;
    }>,
  ): Promise<CreatedPartnerInvitation> {
    const status = await this.repository.getPartnerStatus(partnerCompanyId);

    if (!status) {
      throw new PartnerInvitationPartnerNotFoundError();
    }

    if (!inviteablePartnerStatuses.includes(status)) {
      throw new PartnerInvitationPartnerStateError(status);
    }

    const email = normalizeEmail(input.email);
    const now = new Date();

    await this.repository.expirePending(partnerCompanyId, now);

    const existingUser = await this.repository.findExistingUserByEmail(email);

    if (existingUser) {
      throw new PartnerInvitationExistingUserError();
    }

    const pending = await this.repository.findPending(
      partnerCompanyId,
      email,
    );

    if (pending) {
      if (input.resend) {
        await this.repository.revoke(pending.id, now);
      } else {
        throw new PartnerInvitationAlreadyPendingError();
      }
    }

    const token = createToken();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
    const mail = await input.prepareMail?.(token, email, new Date(expiresAt.getTime() - 5 * 60 * 1000));

    const invitation = await this.repository.create({
      partnerCompanyId,
      email,
      name: input.name.trim(),
      tokenHash: hashToken(token),
      expiresAt,
      createdByUserId: input.createdByUserId,
    }, mail);

    return {
      invitation: toView(invitation),
      token,
    };
  }

  async revoke(
    partnerCompanyId: string,
    invitationId: string,
  ): Promise<PartnerInvitationView> {
    await this.repository.expirePending(partnerCompanyId, new Date());

    const invitation = await this.repository.findByIdForPartner(
      partnerCompanyId,
      invitationId,
    );

    if (!invitation) {
      throw new PartnerInvitationNotFoundError();
    }

    if (invitation.status !== "PENDING") {
      throw new PartnerInvitationStateError(invitation.status);
    }

    const revoked = await this.repository.revoke(
      invitation.id,
      new Date(),
    );

    return toView(revoked);
  }
}
