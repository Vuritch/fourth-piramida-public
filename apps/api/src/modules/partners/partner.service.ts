import {
  partnerCompanyStatuses,
  type CreatePartnerCompanyInput,
  type PartnerCompanyRecord,
  type PartnerCompanyRepository,
  type PartnerCompanyStatus,
  type UpdatePartnerCompanyProfileInput,
} from "./partner.repository.js";
import { assertPreferredCurrency } from "./partner-profile.validation.js";
import type { MutationContext } from "../../mutation-context.js";
import { hasPermission } from "@fourth-piramida/access";
import { requestAccess } from "../../access-context.js";
import { AccessError } from "../access/access.service.js";

export type PartnerCompanyView = Readonly<{
  id: string;
  negativeWalletWarningEnabled?: boolean;
  legalName: string;
  displayName: string | null;
  country: string | null;
  city: string | null;
  businessType: string | null;
  website: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  preferredSettlementCurrency: string | null;
  scheduledSettlementCurrency: string | null;
  scheduledSettlementCurrencyEffectiveAt: string | null;
  estimatedMonthlyVolume: string | null;
  applicationNotes: string | null;
  status: PartnerCompanyRecord["status"];
  createdAt: string;
  updatedAt: string;
}>;

export class PartnerCompanyNotFoundError extends Error {
  constructor() {
    super("Partner company was not found.");
    this.name = "PartnerCompanyNotFoundError";
  }
}

export class PartnerCompanyArchivedError extends Error {
  constructor() {
    super("Archived partner companies cannot be modified.");
    this.name = "PartnerCompanyArchivedError";
  }
}

export class PartnerCompanyTransitionError extends Error {
  constructor(
    currentStatus: PartnerCompanyStatus,
    targetStatus: PartnerCompanyStatus,
  ) {
    super(
      `Partner status cannot change from ${currentStatus} to ${targetStatus}.`,
    );
    this.name = "PartnerCompanyTransitionError";
  }
}

function toView(record: PartnerCompanyRecord): PartnerCompanyView {
  return {
    id: record.id,
    negativeWalletWarningEnabled: record.negativeWalletWarningEnabled ?? false,
    legalName: record.legalName,
    displayName: record.displayName,
    country: record.country,
    city: record.city,
    businessType: record.businessType,
    website: record.website,
    contactName: record.contactName,
    contactEmail: record.contactEmail,
    contactPhone: record.contactPhone,
    preferredSettlementCurrency: record.preferredSettlementCurrency,
    scheduledSettlementCurrency: record.scheduledSettlementCurrency ?? null,
    scheduledSettlementCurrencyEffectiveAt: record.scheduledSettlementCurrencyEffectiveAt ? record.scheduledSettlementCurrencyEffectiveAt.toISOString() : null,
    estimatedMonthlyVolume: record.estimatedMonthlyVolume,
    applicationNotes: record.applicationNotes,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

const PARTNER_EXPORT_LIMIT = 5000;

export class PartnerExportLimitError extends Error {
  constructor() {
    super("The export exceeds 5,000 agencies. Narrow your filters or export selected agencies.");
    this.name = "PartnerExportLimitError";
  }
}

export class PartnerCompanyService {
  constructor(
    private readonly repository: PartnerCompanyRepository,
  ) {}

  async list(): Promise<readonly PartnerCompanyView[]> {
    const records = await this.repository.listRecords();
    return records.map(toView);
  }

  async exportCsv(filter: Readonly<{ search?: string | undefined; status?: PartnerCompanyStatus | undefined; ids?: readonly string[] | undefined }>): Promise<{ csv: string; count: number }> {
    const items = await this.repository.listFiltered(filter, PARTNER_EXPORT_LIMIT + 1);
    if (items.length > PARTNER_EXPORT_LIMIT) throw new PartnerExportLimitError();
    const headers = [
      "Partner ID",
      "Display Name",
      "Legal Name",
      "Status",
      "Country",
      "City",
      "Business Type",
      "Currency",
      "Contact Name",
      "Contact Email",
      "Contact Phone",
      "Registered Date",
    ];
    const escapeCsv = (val: unknown) => {
      let str = String(val ?? "");
      if (/^[\s]*[=+\-@]/.test(str)) str = `'${str}`;
      return `"${str.replaceAll('"', '""')}"`;
    };
    const rows = items.map((p) => [
      p.id,
      p.displayName ?? "",
      p.legalName,
      p.status,
      p.country ?? "",
      p.city ?? "",
      p.businessType ?? "",
      p.preferredSettlementCurrency ?? "",
      p.contactName ?? "",
      p.contactEmail ?? "",
      p.contactPhone ?? "",
      p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : "",
    ]);
    return {
      csv: [
        headers.map(escapeCsv).join(","),
        ...rows.map((r) => r.map(escapeCsv).join(",")),
      ].join("\r\n"),
      count: items.length,
    };
  }

  async page(cursor: string | null, limit: number, filter: Readonly<{
    search?: string | undefined; status?: PartnerCompanyStatus | undefined;
  }>) {
    const page = await this.repository.pageRecords(cursor, limit, filter);
    return { ...page, items: page.items.map(toView) };
  }

  async getById(id: string): Promise<PartnerCompanyView> {
    const record = await this.requireRecord(id);
    return toView(record);
  }

  async createDraft(
    input: CreatePartnerCompanyInput,
  ): Promise<PartnerCompanyView> {
    await assertPreferredCurrency(input.preferredSettlementCurrency);
    const created = await this.repository.createDraft(input);
    return toView(created);
  }

  async updateProfile(
    id: string,
    input: UpdatePartnerCompanyProfileInput,
    context?: MutationContext,
  ): Promise<PartnerCompanyView> {
    const current = await this.requireRecord(id);

    if (current.status === "ARCHIVED") {
      throw new PartnerCompanyArchivedError();
    }

    await assertPreferredCurrency(input.preferredSettlementCurrency, current.preferredSettlementCurrency);
    const updated = await this.repository.updateProfile(id, input, context);
    return toView(updated);
  }

  async changeStatus(
    id: string,
    targetStatus: PartnerCompanyStatus,
    context?: MutationContext,
    billingType?: "WALLET" | "MONTHLY",
  ): Promise<PartnerCompanyView> {
    const access = requestAccess.getStore();
    if (access && !access.owner && !hasPermission(access, "partners.approve")) {
      throw new AccessError("PERMISSION_REQUIRED", "Required permission: partners.approve.");
    }

    const current = await this.requireRecord(id);

    if (current.status === targetStatus) {
      return toView(current);
    }

    if (!partnerCompanyStatuses.includes(targetStatus)) {
      throw new PartnerCompanyTransitionError(
        current.status,
        targetStatus,
      );
    }

    const updated = await this.repository.updateStatus(
      id,
      targetStatus,
      targetStatus === "ARCHIVED" ? new Date() : null,
      { status: current.status, updatedAt: current.updatedAt },
      context,
      billingType,
    );

    return toView(updated);
  }

  private async requireRecord(id: string): Promise<PartnerCompanyRecord> {
    const record = await this.repository.findById(id);

    if (!record) {
      throw new PartnerCompanyNotFoundError();
    }

    return record;
  }
}
