import { auditConfigWrite } from "../audit/audit-recording.js";
import { database, databaseSchemaSql } from "../../database.js";
import { ConcurrentMutationError, type MutationContext } from "../../mutation-context.js";
import { notifyPartnerProfileUpdated, notifyPartnerStatusChanged } from "./partner-notifications.js";
import { checkAndApplyScheduledCurrency } from "./partner-currency-request.service.js";

import type {
  CreatePartnerCompanyInput,
  PartnerCompanyRecord,
  PartnerCompanyRepository,
  PartnerCompanyStatus,
  UpdatePartnerCompanyProfileInput,
} from "./partner.repository.js";

function mapPartnerCompany(
  record: Readonly<{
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
    scheduledSettlementCurrency?: string | null;
    scheduledSettlementCurrencyEffectiveAt?: Date | null;
    estimatedMonthlyVolume: string | null;
    applicationNotes: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    archivedAt: Date | null;
  }>,
): PartnerCompanyRecord {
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
    preferredSettlementCurrency: record.preferredSettlementCurrency?.trim() ?? null,
    scheduledSettlementCurrency: record.scheduledSettlementCurrency?.trim() ?? null,
    scheduledSettlementCurrencyEffectiveAt: record.scheduledSettlementCurrencyEffectiveAt ?? null,
    estimatedMonthlyVolume: record.estimatedMonthlyVolume,
    applicationNotes: record.applicationNotes,
    status: record.status as PartnerCompanyStatus,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    archivedAt: record.archivedAt,
  };
}

function profileData(input: CreatePartnerCompanyInput) {
  return {
    ...(input.negativeWalletWarningEnabled !== undefined ? { negativeWalletWarningEnabled: input.negativeWalletWarningEnabled } : {}),
    legalName: input.legalName,
    displayName: input.displayName,
    ...(input.country !== undefined ? { country: input.country } : {}),
    ...(input.city !== undefined ? { city: input.city } : {}),
    ...(input.businessType !== undefined ? { businessType: input.businessType } : {}),
    ...(input.website !== undefined ? { website: input.website } : {}),
    ...(input.contactName !== undefined ? { contactName: input.contactName } : {}),
    ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
    ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
    ...(input.preferredSettlementCurrency !== undefined ? { preferredSettlementCurrency: input.preferredSettlementCurrency } : {}),
    ...(input.scheduledSettlementCurrency !== undefined ? { scheduledSettlementCurrency: input.scheduledSettlementCurrency } : {}),
    ...(input.scheduledSettlementCurrencyEffectiveAt !== undefined ? { scheduledSettlementCurrencyEffectiveAt: input.scheduledSettlementCurrencyEffectiveAt } : {}),
    ...(input.estimatedMonthlyVolume !== undefined ? { estimatedMonthlyVolume: input.estimatedMonthlyVolume } : {}),
    ...(input.applicationNotes !== undefined ? { applicationNotes: input.applicationNotes } : {}),
  };
}

export class PrismaPartnerCompanyRepository
  implements PartnerCompanyRepository
{
  async listRecords(): Promise<readonly PartnerCompanyRecord[]> {
    const records = await database.partnerCompany.findMany({
      orderBy: [
        {
          createdAt: "desc",
        },
        {
          legalName: "asc",
        },
      ],
    });

    return records.map(mapPartnerCompany);
  }

  async listFiltered(filter: Readonly<{
    search?: string | undefined;
    status?: PartnerCompanyStatus | undefined;
    ids?: readonly string[] | undefined;
  }>, limit: number): Promise<readonly PartnerCompanyRecord[]> {
    const search = filter.search?.trim();
    const where = {
      ...(filter.ids !== undefined ? { id: { in: [...filter.ids] } } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(search ? { OR: [
        { legalName: { contains: search, mode: "insensitive" as const } },
        { displayName: { contains: search, mode: "insensitive" as const } },
        { contactEmail: { contains: search, mode: "insensitive" as const } },
        { users: { some: { email: { contains: search, mode: "insensitive" as const } } } },
        ...(/^[0-9a-fA-F-]{36}$/.test(search) ? [{ id: search }] : []),
      ] } : {}),
    };
    const records = await database.partnerCompany.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { legalName: "asc" }, { id: "asc" }],
      take: limit,
    });
    return records.map(mapPartnerCompany);
  }

  async pageRecords(cursor: string | null, limit: number, filter: Readonly<{
    search?: string | undefined; status?: PartnerCompanyStatus | undefined;
  }>) {
    const search = filter.search?.trim();
    const where = { ...(filter.status ? { status: filter.status } : {}),
      ...(search ? { OR: [
        { legalName: { contains: search, mode: "insensitive" as const } },
        { displayName: { contains: search, mode: "insensitive" as const } },
        { contactEmail: { contains: search, mode: "insensitive" as const } },
        { users: { some: { email: { contains: search, mode: "insensitive" as const } } } },
        ...(/^[0-9a-fA-F-]{36}$/.test(search) ? [{ id: search }] : []),
      ] } : {}) };
    const [found, total, all, active, pending, changesRequested, drafts, archived] = await Promise.all([
      database.partnerCompany.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      database.partnerCompany.count({ where }),
      database.partnerCompany.count(),
      database.partnerCompany.count({ where: { status: "ACTIVE" } }),
      database.partnerCompany.count({ where: { status: "PENDING_REVIEW" } }),
      database.partnerCompany.count({ where: { status: "CHANGES_REQUESTED" } }),
      database.partnerCompany.count({ where: { status: "DRAFT" } }),
      database.partnerCompany.count({ where: { status: "ARCHIVED" } }),
    ]);
    const items = found.slice(0, limit);
    return { items: items.map(mapPartnerCompany), total,
      nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null,
      stats: { total: all, active, pending, changesRequested, drafts, archived, inactive: all - active - pending - changesRequested - drafts } };
  }

  async findById(id: string): Promise<PartnerCompanyRecord | null> {
    await checkAndApplyScheduledCurrency(id);

    const record = await database.partnerCompany.findUnique({
      where: { id },
    });

    return record ? mapPartnerCompany(record) : null;
  }

  async createDraft(
    input: CreatePartnerCompanyInput,
  ): Promise<PartnerCompanyRecord> {
    const record = await auditConfigWrite({category:"PARTNER",entityType:"PARTNER_COMPANY",table:"partner_companies",action:"PARTNER_CREATED"},async tx=>{const args={
      data: profileData(input),
    };const before=null;const after=await tx.partnerCompany.create(args);const keys=Object.keys(args.data);const pick=(row:unknown)=>row?Object.fromEntries(Object.entries(row).filter(([key])=>keys.includes(key))):null;return {before:pick(before),after:pick(after),result:after,entityId:after.id};});

    return mapPartnerCompany(record);
  }

  async updateProfile(
    id: string,
    input: UpdatePartnerCompanyProfileInput,
    context?: MutationContext,
  ): Promise<PartnerCompanyRecord> {
    const record = await database.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.partner_companies WHERE id=$1::uuid FOR UPDATE`,id);
      const before=await tx.partnerCompany.findUnique({where:{id}});
      const changed = await tx.partnerCompany.updateMany({ where: { id, status: { not: "ARCHIVED" } }, data: profileData(input) });
      const after=await tx.partnerCompany.findUniqueOrThrow({where:{id}});
      const keys=Object.keys(profileData(input));
      const pick=(row:unknown)=>Object.fromEntries(Object.entries(row??{}).filter(([key])=>keys.includes(key)));
      if (changed.count !== 1) throw new ConcurrentMutationError();
      const audit = await tx.administrativeAuditEvent.create({ data: { actorId: context?.actorId ?? null, requestId: context?.requestId ?? null,
        partnerCompanyId: id, category: "SETTINGS", entityType: "PARTNER_COMPANY", entityId: id,
        action: "PARTNER_PROFILE_CHANGED", detail: JSON.stringify({before:pick(before),after:pick(after),reason:context?.reason??null}) } });
      if (context?.actorId) {
        await notifyPartnerProfileUpdated(tx, id, audit.id, Object.keys(input));
      }
      return tx.partnerCompany.findUniqueOrThrow({ where: { id } });
    });

    return mapPartnerCompany(record);
  }

  async updateStatus(
    id: string,
    status: PartnerCompanyStatus,
    archivedAt: Date | null,
    expected: Readonly<{ status: PartnerCompanyStatus; updatedAt: Date }>,
    context?: MutationContext,
    billingType?: "WALLET" | "MONTHLY",
  ): Promise<PartnerCompanyRecord> {
    const record = await database.$transaction(async (tx) => {
      const changed = await tx.partnerCompany.updateMany({
        where: { id, status: expected.status, updatedAt: expected.updatedAt }, data: { status, archivedAt },
      });
      if (changed.count !== 1) throw new ConcurrentMutationError();
      if (status === "ACTIVE") {
        await tx.partnerWallet.upsert({
          where: { partnerCompanyId: id },
          create: { partnerCompanyId: id, status: "ACTIVE" },
          update: { status: "ACTIVE", version: { increment: 1 } },
        });
        const mode = "MONTHLY" as const;
        const offsetDays = null;
        const actorId = context?.actorId ?? (await tx.user.findFirst({ where: { role: "ADMIN" } }))?.id;
        if (actorId) {
          const latestTerm = await tx.partnerPaymentTermVersion.findFirst({
            where: { partnerCompanyId: id },
            orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
          });
          if (!latestTerm || latestTerm.mode !== mode || latestTerm.offsetDays !== offsetDays) {
            await tx.partnerPaymentTermVersion.create({
              data: {
                partnerCompanyId: id,
                mode,
                offsetDays,
                reason: (context?.reason?.trim() && context.reason.trim().length >= 10)
                  ? context.reason.trim()
                  : "Assigned default payment terms on partner activation",
                createdByUserId: actorId,
              },
            });
            await tx.partnerDueState.updateMany({
              where: { partnerCompanyId: id },
              data: { requiresRebuild: true, revision: { increment: 1 } },
            });
          }
        }
      }

      if (status === "SUSPENDED" || status === "ARCHIVED") {
        await tx.session.deleteMany({
          where: { user: { partnerCompanyId: id } },
        });
      }

      const audit = await tx.administrativeAuditEvent.create({ data: {
        actorId: context?.actorId ?? null, requestId: context?.requestId ?? null,
        partnerCompanyId: id, category: "SETTINGS", entityType: "PARTNER_COMPANY", entityId: id,
        action: `PARTNER_${status}`, detail: JSON.stringify({before:{status:expected.status},after:{status},billingType,reason:context?.reason??null}),
      } });
      if (context?.actorId) {
        await notifyPartnerStatusChanged(tx, id, audit.id, expected.status, status, context?.reason);
      }
      return tx.partnerCompany.findUniqueOrThrow({ where: { id } });
    });

    return mapPartnerCompany(record);
  }
}
