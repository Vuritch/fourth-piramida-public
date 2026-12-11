import type {
  PartnerCompanyStatus,
} from "../partners/partner.repository.js";
import type {
  PartnerCompanyContextRepository,
} from "./partner-company-context.repository.js";

export const workspaceBlockedStatuses: readonly PartnerCompanyStatus[] = [
  "SUSPENDED",
  "REJECTED",
  "ARCHIVED",
];

export type PartnerCompanyAccessView = Readonly<{
  partnerCompanyId: string;
  legalName: string;
  displayName: string | null;
  status: PartnerCompanyStatus;
  workspaceAllowed: boolean;
  operationalAllowed: boolean;
  restriction:
    | "SUSPENDED"
    | "REJECTED"
    | "ARCHIVED"
    | "NOT_ACTIVE"
    | null;
}>;

export class PartnerCompanyAccessNotLinkedError extends Error {
  constructor() {
    super("This Partner Admin account is not linked to a partner company.");
    this.name = "PartnerCompanyAccessNotLinkedError";
  }
}

export class PartnerCompanyAccessNotFoundError extends Error {
  constructor() {
    super("The partner company linked to this account was not found.");
    this.name = "PartnerCompanyAccessNotFoundError";
  }
}

export class PartnerCompanyWorkspaceBlockedError extends Error {
  constructor(
    readonly status: PartnerCompanyStatus,
  ) {
    super(
      `Partner workspace access is unavailable while the company is ${status}.`,
    );
    this.name = "PartnerCompanyWorkspaceBlockedError";
  }
}

export class PartnerCompanyOperationalBlockedError extends Error {
  constructor(
    readonly status: PartnerCompanyStatus,
  ) {
    super(
      `Partner operational access requires an ACTIVE company. Current status: ${status}.`,
    );
    this.name = "PartnerCompanyOperationalBlockedError";
  }
}

export function isPartnerWorkspaceAllowed(
  status: PartnerCompanyStatus,
): boolean {
  return !workspaceBlockedStatuses.includes(status);
}

export function isPartnerOperationalAllowed(
  status: PartnerCompanyStatus,
): boolean {
  return status === "ACTIVE";
}

function getRestriction(
  status: PartnerCompanyStatus,
): PartnerCompanyAccessView["restriction"] {
  if (status === "SUSPENDED") {
    return "SUSPENDED";
  }

  if (status === "REJECTED") {
    return "REJECTED";
  }

  if (status === "ARCHIVED") {
    return "ARCHIVED";
  }

  if (status !== "ACTIVE") {
    return "NOT_ACTIVE";
  }

  return null;
}

export class PartnerCompanyAccessService {
  constructor(
    private readonly repository: PartnerCompanyContextRepository,
  ) {}

  async getAccess(
    partnerCompanyId: string | null | undefined,
  ): Promise<PartnerCompanyAccessView> {
    if (!partnerCompanyId) {
      throw new PartnerCompanyAccessNotLinkedError();
    }

    const company = await this.repository.findById(partnerCompanyId);

    if (!company) {
      throw new PartnerCompanyAccessNotFoundError();
    }

    return {
      partnerCompanyId: company.id,
      legalName: company.legalName,
      displayName: company.displayName,
      status: company.status,
      workspaceAllowed: isPartnerWorkspaceAllowed(company.status),
      operationalAllowed: isPartnerOperationalAllowed(company.status),
      restriction: getRestriction(company.status),
    };
  }

  async assertWorkspaceAccess(
    partnerCompanyId: string | null | undefined,
  ): Promise<PartnerCompanyAccessView> {
    const access = await this.getAccess(partnerCompanyId);

    if (!access.workspaceAllowed) {
      throw new PartnerCompanyWorkspaceBlockedError(access.status);
    }

    return access;
  }

  async assertOperationalAccess(
    partnerCompanyId: string | null | undefined,
  ): Promise<PartnerCompanyAccessView> {
    const access = await this.getAccess(partnerCompanyId);

    if (!access.operationalAllowed) {
      throw new PartnerCompanyOperationalBlockedError(access.status);
    }

    return access;
  }
}
