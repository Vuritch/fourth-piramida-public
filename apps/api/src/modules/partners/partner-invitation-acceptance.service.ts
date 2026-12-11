import { createHash } from "node:crypto";

import type {
  InvitationAcceptanceResult,
  InvitationAcceptanceView,
  PartnerInvitationAcceptanceRepository,
} from "./partner-invitation-acceptance.repository.js";

export class InvitationNotFoundError extends Error {
  constructor() {
    super("This invitation is invalid or no longer available.");
    this.name = "InvitationNotFoundError";
  }
}

export class InvitationExpiredError extends Error {
  constructor() {
    super("This invitation has expired.");
    this.name = "InvitationExpiredError";
  }
}

export class InvitationUnavailableError extends Error {
  constructor() {
    super("This invitation has already been used or revoked.");
    this.name = "InvitationUnavailableError";
  }
}

export class InvitationPartnerUnavailableError extends Error {
  constructor() {
    super("This partner company cannot currently accept invitations.");
    this.name = "InvitationPartnerUnavailableError";
  }
}

export class InvitationUserExistsError extends Error {
  constructor() {
    super("A user account already exists for this email address.");
    this.name = "InvitationUserExistsError";
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function unwrapInspection(
  result: Awaited<
    ReturnType<PartnerInvitationAcceptanceRepository["inspect"]>
  >,
): InvitationAcceptanceView {
  switch (result.kind) {
    case "AVAILABLE":
      return result.invitation;
    case "NOT_FOUND":
      throw new InvitationNotFoundError();
    case "EXPIRED":
      throw new InvitationExpiredError();
    case "UNAVAILABLE":
      throw new InvitationUnavailableError();
    case "PARTNER_BLOCKED":
      throw new InvitationPartnerUnavailableError();
  }
}

function unwrapAcceptance(
  result: InvitationAcceptanceResult,
) {
  switch (result.kind) {
    case "ACCEPTED":
      return result.user;
    case "NOT_FOUND":
      throw new InvitationNotFoundError();
    case "EXPIRED":
      throw new InvitationExpiredError();
    case "UNAVAILABLE":
      throw new InvitationUnavailableError();
    case "PARTNER_BLOCKED":
      throw new InvitationPartnerUnavailableError();
    case "USER_EXISTS":
      throw new InvitationUserExistsError();
  }
}

export class PartnerInvitationAcceptanceService {
  constructor(
    private readonly repository: PartnerInvitationAcceptanceRepository,
    private readonly hashPassword: (password: string) => Promise<string>,
  ) {}

  async inspect(token: string): Promise<InvitationAcceptanceView> {
    const result = await this.repository.inspect(
      hashToken(token),
      new Date(),
    );

    return unwrapInspection(result);
  }

  async accept(
    token: string,
    password: string,
  ) {
    const passwordHash = await this.hashPassword(password);

    const result = await this.repository.accept({
      tokenHash: hashToken(token),
      passwordHash,
      acceptedAt: new Date(),
    });

    return unwrapAcceptance(result);
  }
}
