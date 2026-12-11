import type { Prisma } from "@fourth-piramida/database";
import { hasPermission } from "@fourth-piramida/access";
import { requestAccess } from "../../access-context.js";
import { statementBookingContext } from "./statement-booking-context.js";
import { database, databaseSchemaSql } from "../../database.js";
import { statementPage, type StatementPageFilter } from "./statement-page.js";
import { frozenStatementPage } from "./statement-page-sql.js";

export class PartnerStatementConflictError extends Error {
  constructor(message: string) { super(message); this.name = "PartnerStatementConflictError"; }
}
export class PartnerStatementNotFoundError extends Error {
  constructor() { super("The statement was not found."); this.name = "PartnerStatementNotFoundError"; }
}

function minor(value: string): bigint {
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = (negative ? value.slice(1) : value).split(".");
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -result : result;
}

function money(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

const statementView = {
  id: true, partnerCompanyId: true, currencyCode: true, periodStart: true, periodEnd: true,
  openingBalance: true, closingBalance: true, status: true, preparedAt: true, issuedAt: true,
  acceptedAt: true, closedAt: true,
  partnerCompany: {
    select: {
      id: true,
      legalName: true,
      displayName: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      country: true,
      city: true,
      businessType: true,
    },
  },
  reconciliation: { select: { id: true, originalOpeningBalance: true, originalClosingBalance: true,
    frozenLinesTotal: true, frozenLineCount: true, correctedClosingBalance: true, reason: true, createdAt: true,
    actor: { select: { name: true, role: true } } } },
} as const;

export class PartnerStatementService {
  async detailPage(statementId: string, scopePartnerCompanyId: string | null, filter: StatementPageFilter) {
    const header = await database.partnerStatement.findFirst({ where: { id: statementId,
      ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId, status: { notIn: ["PREPARED", "VOIDED"] as const } } : {}) },
      select: { ...statementView, events: { select: { id: true, action: true, note: true, createdAt: true,
        actor: { select: { name: true, role: true } } }, orderBy: { createdAt: "asc" } } } });
    if (!header) throw new PartnerStatementNotFoundError();
    const page = await frozenStatementPage(statementId, header.currencyCode, filter);
    if (!page) {
      const detail = await this.detail(statementId, scopePartnerCompanyId);
      return statementPage({ ...detail, lines: detail.lines.map(line => ({ ...line,
        signedAmount: line.signedAmount.toFixed(2), postedAt: line.postedAt.toISOString() })) }, filter);
    }
    const access = requestAccess.getStore();
    const canFinance = !access || hasPermission(access, "finance.view"), canDisputes = !access || hasPermission(access, "disputes.view");
    const [current, cases] = await Promise.all([
      canFinance ? database.ledgerDailyTotal.aggregate({ where: { partnerCompanyId: header.partnerCompanyId,
        currencyCode: header.currencyCode }, _sum: { signedAmount: true } }) : null,
      canDisputes ? database.$queryRawUnsafe<{ id: string; subject: string; status: string; total: number }[]>(`
        SELECT d.id,d.subject,d.status::text AS status,count(*) OVER()::integer AS total FROM ${databaseSchemaSql}.disputes d
        WHERE d.partner_company_id=$2::uuid AND d.status::text IN ('OPEN','UNDER_REVIEW','WAITING_FOR_PARTNER') AND (
          d.target_type::text='STATEMENT' AND d.target_id=$1::uuid OR
          EXISTS (SELECT 1 FROM ${databaseSchemaSql}.partner_statement_lines l WHERE l.statement_id=$1::uuid AND (
            d.target_type::text='STATEMENT_LINE' AND d.target_id=l.id OR d.target_type::text='BOOKING' AND d.target_id=l.booking_id
          ))) ORDER BY d.created_at,d.id LIMIT 10`, statementId, header.partnerCompanyId) : null,
    ]);
    return { ...header, ...page, currentFinanceBalance: current ? current._sum.signedAmount?.toFixed(2) ?? "0.00" : null,
      relatedCases: cases?.map(({ total: _total, ...item }) => item) ?? null, relatedCaseCount: cases ? cases[0]?.total ?? 0 : null,
      contextMode: "FROZEN_AT_PREPARATION" };
  }

  async reconcile(statementId: string, actorId: string, reason: string | null) {
    if (!reason || reason.trim().length < 10 || reason.length > 1000) {
      throw new PartnerStatementConflictError("Provide a clear note of 10 to 1000 characters.");
    }
    await database.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: { role: true } });
      if (!["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(actor?.role ?? "")) throw new PartnerStatementConflictError("Only an admin can reconcile a statement.");
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.partner_statements WHERE id = $1::uuid FOR UPDATE`, statementId);
      const statement = await tx.partnerStatement.findUnique({ where: { id: statementId },
        include: { reconciliation: true, lines: { select: { signedAmount: true } } } });
      if (!statement) throw new PartnerStatementNotFoundError();
      if (statement.reconciliation) return; // A repeated request never creates a second correction or audit event.
      if (!statement.issuedAt || statement.status === "VOIDED") throw new PartnerStatementConflictError("Only issued statements can be reconciled.");
      const total = statement.lines.reduce((sum, line) => sum + minor(line.signedAmount.toFixed(2)), 0n);
      const corrected = minor(statement.openingBalance.toFixed(2)) + total;
      if (corrected === minor(statement.closingBalance.toFixed(2))) throw new PartnerStatementConflictError("This statement already reconciles.");
      await tx.partnerStatementReconciliation.create({ data: { statementId, actorId,
        originalOpeningBalance: statement.openingBalance, originalClosingBalance: statement.closingBalance,
        frozenLinesTotal: money(total), frozenLineCount: statement.lines.length,
        correctedClosingBalance: money(corrected), reason: reason.trim() } });
    });
    return database.partnerStatement.findUniqueOrThrow({ where: { id: statementId }, select: statementView });
  }

  async list(partnerCompanyId: string | null, visibleToPartner = false) {
    return database.partnerStatement.findMany({
      where: { ...(partnerCompanyId ? { partnerCompanyId } : {}),
        ...(visibleToPartner ? { status: { notIn: ["PREPARED", "VOIDED"] as const } } : {}) }, select: statementView,
      orderBy: { preparedAt: "desc" }, take: 100,
    });
  }

  async page(partnerCompanyId: string | null, visibleToPartner: boolean,
    cursor: string | null, limit = 50, filter: Readonly<{ status?: string | undefined;
      search?: string | undefined }> = {}) {
    const search = filter.search?.trim();
    const matchingStatuses = ["PREPARED", "VOIDED", "AWAITING_PARTNER_REVIEW",
      "DISPUTED", "RESOLVED", "CLOSED"].filter((status) =>
      search && status.toLowerCase().includes(search.toLowerCase())) as
      ("PREPARED" | "VOIDED" | "AWAITING_PARTNER_REVIEW" | "DISPUTED" | "RESOLVED" | "CLOSED")[];
    const datePattern = /^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(search ?? "") ? search : null;
    const start = datePattern ? new Date(`${datePattern}${datePattern.length === 4 ? "-01-01" :
      datePattern.length === 7 ? "-01" : ""}T00:00:00.000Z`) : null;
    const end = start && !Number.isNaN(start.getTime()) ? new Date(Date.UTC(
      start.getUTCFullYear() + (datePattern?.length === 4 ? 1 : 0),
      start.getUTCMonth() + (datePattern?.length === 7 ? 1 : 0),
      start.getUTCDate() + (datePattern?.length === 10 ? 1 : 0))) : null;
    const where = { ...(partnerCompanyId ? { partnerCompanyId } : {}),
      AND: [
        ...(visibleToPartner ? [{ status: { notIn: ["PREPARED" as const, "VOIDED" as const] } }] : []),
        ...(filter.status && filter.status !== "ALL" ? [{ status: filter.status as
          "PREPARED" | "VOIDED" | "AWAITING_PARTNER_REVIEW" | "DISPUTED" | "RESOLVED" | "CLOSED" }] : []),
        ...(search ? [{ OR: [
          { currencyCode: { contains: search, mode: "insensitive" as const } },
          ...(matchingStatuses.length ? [{ status: { in: matchingStatuses } }] : []),
          ...(start && end ? [
            { periodStart: { gte: start, lt: end } },
            { periodEnd: { gte: start, lt: end } },
          ] : []),
        ] }] : []),
      ] };
    const [found, total, byStatus] = await Promise.all([
      database.partnerStatement.findMany({ where, select: statementView,
        orderBy: [{ preparedAt: "desc" }, { id: "desc" }], take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      database.partnerStatement.count({ where }),
      database.partnerStatement.groupBy({ by: ["status"], _count: { _all: true }, where: {
        ...(partnerCompanyId ? { partnerCompanyId } : {}),
        ...(visibleToPartner ? { status: { notIn: ["PREPARED", "VOIDED"] as const } } : {}) } }),
    ]);
    const items = found.slice(0, limit);
    return { items, total, byStatus: Object.fromEntries(byStatus.map((row) => [row.status, row._count._all])),
      nextCursor: found.length > limit ? items[items.length - 1]?.id ?? null : null };
  }

  async detail(statementId: string, scopePartnerCompanyId: string | null, client: Pick<typeof database, "partnerStatement"> = database) {
    const statement = await client.partnerStatement.findFirst({
      where: { id: statementId, ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId,
        status: { notIn: ["PREPARED", "VOIDED"] as const } } : {}) },
      select: { ...statementView, bookingSnapshots: true,
        lines: { select: { id: true, ledgerEntryId: true, signedAmount: true, type: true,
          bookingId: true, postedAt: true, memo: true }, orderBy: [{ postedAt: "asc" }, { id: "asc" }] },
        events: { select: { id: true, action: true, note: true, createdAt: true,
          actor: { select: { name: true, role: true } } },
          orderBy: { createdAt: "asc" } },
      },
    });
    if (!statement) throw new PartnerStatementNotFoundError();

    const bookingIds = [...new Set(statement.lines.flatMap((l) => (l.bookingId ? [l.bookingId] : [])))];
    const reader = "booking" in client ? client as typeof database : database;
    const contexts = statement.bookingSnapshots as unknown as Record<string, Awaited<ReturnType<typeof statementBookingContext>>[string]> | null;
    let bookingMap: Map<string, any>;
    if (contexts && Object.keys(contexts).length > 0) {
      const needsEnrichment = Object.values(contexts).some((c: any) =>
        (c?.isPartiallyCancelled || Number(c?.cancelledEntitlementAmount || 0) > 0) &&
        (!c?.cancelledPaxBreakdown || c?.activeTourCost == null || (c?.cancellationFee != null && c?.cancellationFee === c?.cancelledEntitlementAmount))
      );
      if (needsEnrichment && bookingIds.length > 0) {
        const liveContexts = await statementBookingContext(reader, bookingIds,
          statement.currencyCode.trim(), statement.periodStart, statement.periodEnd);
        const merged: Record<string, any> = {};
        for (const [id, frozen] of Object.entries(contexts)) {
          merged[id] = { ...frozen, ...(liveContexts[id] || {}) };
        }
        bookingMap = new Map(Object.entries(merged));
      } else {
        bookingMap = new Map(Object.entries(contexts));
      }
    } else {
      bookingMap = new Map(Object.entries(await statementBookingContext(reader, bookingIds,
        statement.currencyCode.trim(), statement.periodStart, statement.periodEnd)));
    }

    const enrichedLines = statement.lines.map((line) => ({
      ...line,
      booking: line.bookingId ? bookingMap.get(line.bookingId) ?? null : null,
    }));

    const access = requestAccess.getStore();
    const canFinance = !access || hasPermission(access,"finance.view"), canDisputes = !access || hasPermission(access,"disputes.view");
    const caseWhere: Prisma.DisputeWhereInput = {partnerCompanyId:statement.partnerCompanyId,status:{in:["OPEN","UNDER_REVIEW","WAITING_FOR_PARTNER"]},OR:[{targetType:"STATEMENT",targetId:statement.id},{targetType:"STATEMENT_LINE",targetId:{in:statement.lines.map(l=>l.id)}},{targetType:"BOOKING",targetId:{in:bookingIds}}]};
    const [current, relatedCases, relatedCaseCount] = await Promise.all([
      canFinance ? reader.ledgerDailyTotal.aggregate({where:{partnerCompanyId:statement.partnerCompanyId,currencyCode:statement.currencyCode},_sum:{signedAmount:true}}) : null,
      canDisputes ? reader.dispute.findMany({where:caseWhere,select:{id:true,subject:true,status:true},orderBy:{createdAt:"asc"},take:10}) : null,
      canDisputes ? reader.dispute.count({where:caseWhere}) : null,
    ]);
    return { ...statement, currentFinanceBalance: current ? current._sum.signedAmount?.toFixed(2) ?? "0.00" : null, relatedCases, relatedCaseCount, contextMode: contexts ? "FROZEN_AT_PREPARATION" : "LIVE_HISTORICAL_CONTEXT", lines: enrichedLines };
  }

  async prepare(input: Readonly<{ partnerCompanyId: string; currencyCode: string;
    periodStart: Date; periodEnd: Date; actorId: string }>) {
    if (!Number.isFinite(input.periodStart.getTime()) || !Number.isFinite(input.periodEnd.getTime()) ||
      input.periodStart >= input.periodEnd || input.periodEnd.getTime() > Date.now() ||
      input.periodEnd.getTime() - input.periodStart.getTime() > 366 * 86400000) {
      throw new PartnerStatementConflictError("Choose a completed UTC period of no more than 366 days.");
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await database.$transaction(async (tx) => {
          const lock = await tx.partnerCompany.updateMany({ where: { id: input.partnerCompanyId },
            data: { updatedAt: new Date() } });
          if (lock.count !== 1) throw new PartnerStatementNotFoundError();
          const partner = await tx.partnerCompany.findUniqueOrThrow({ where: { id: input.partnerCompanyId },
            select: { status: true } });
          if (partner.status !== "ACTIVE") throw new PartnerStatementConflictError("The Partner must be active.");
          const currency = await tx.settlementCurrency.findUnique({ where: { code: input.currencyCode } });
          if (!currency) throw new PartnerStatementConflictError("Choose a configured settlement currency.");
          const overlap = await tx.partnerStatement.findFirst({ where: {
            partnerCompanyId: input.partnerCompanyId, currencyCode: input.currencyCode,
            status: { not: "VOIDED" },
            periodStart: { lt: input.periodEnd }, periodEnd: { gt: input.periodStart },
          }, select: { id: true } });
          if (overlap) throw new PartnerStatementConflictError("This period overlaps an existing statement in this currency.");
          const prior = await tx.ledgerEntry.aggregate({ where: { partnerCompanyId: input.partnerCompanyId,
            currencyCode: input.currencyCode, postedAt: { lt: input.periodStart } },
            _sum: { signedAmount: true } });
          const count = await tx.ledgerEntry.count({ where: { partnerCompanyId: input.partnerCompanyId,
            currencyCode: input.currencyCode, postedAt: { gte: input.periodStart, lt: input.periodEnd } } });
          if (count > 10000) throw new PartnerStatementConflictError("This period has too many movements; choose a shorter period.");
          const entries = await tx.ledgerEntry.findMany({ where: { partnerCompanyId: input.partnerCompanyId,
            currencyCode: input.currencyCode, postedAt: { gte: input.periodStart, lt: input.periodEnd } },
            select: { id: true, signedAmount: true, type: true, bookingId: true, postedAt: true, memo: true },
            orderBy: [{ postedAt: "asc" }, { id: "asc" }] });
          const opening = minor(prior._sum.signedAmount?.toFixed(2) ?? "0.00");
          const closing = entries.reduce((total, entry) => total + minor(entry.signedAmount.toFixed(2)), opening);
          const bookingSnapshots = await statementBookingContext(tx, [...new Set(entries.flatMap(e => e.bookingId ? [e.bookingId] : []))], input.currencyCode, input.periodStart, input.periodEnd);
          return tx.partnerStatement.create({ data: { bookingSnapshots,
            partnerCompanyId: input.partnerCompanyId, currencyCode: input.currencyCode,
            periodStart: input.periodStart, periodEnd: input.periodEnd,
            openingBalance: money(opening), closingBalance: money(closing), preparedByUserId: input.actorId,
            lines: { create: entries.map((entry) => ({ ledgerEntryId: entry.id,
              signedAmount: entry.signedAmount, type: entry.type, bookingId: entry.bookingId,
              postedAt: entry.postedAt, memo: entry.memo })) },
            events: { create: { actorId: input.actorId, action: "PREPARED" } },
          }, select: statementView });
        }, { isolationLevel: "Serializable", timeout: 30000 });
      } catch (error) {
        if ((error as { code?: string }).code === "P2034" && attempt < 2) continue;
        throw error;
      }
    }
    throw new PartnerStatementConflictError("The statement changed concurrently; retry.");
  }

  async transition(statementId: string, scopePartnerCompanyId: string | null,
    action: "ISSUE" | "VOID" | "ACCEPT" | "DISPUTE" | "RESOLVE", actorId: string, note: string | null) {
    if (["VOID", "DISPUTE", "RESOLVE"].includes(action) && (!note || note.trim().length < 10 || note.length > 1000)) {
      throw new PartnerStatementConflictError("Provide a clear note of 10 to 1000 characters.");
    }
    if (scopePartnerCompanyId && !["ACCEPT", "DISPUTE"].includes(action) ||
      !scopePartnerCompanyId && !["ISSUE", "VOID", "RESOLVE"].includes(action)) {
      throw new PartnerStatementConflictError("This action is not available to your role.");
    }
    const from = action === "ISSUE" || action === "VOID" ? "PREPARED" : action === "RESOLVE" ? "DISPUTED" :
      action === "DISPUTE" ? "AWAITING_PARTNER_REVIEW" : null;
    const now = new Date();
    return database.$transaction(async (tx) => {
      const statement = await tx.partnerStatement.findFirst({ where: { id: statementId,
        ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
        select: { id: true, status: true, partnerCompanyId: true, currencyCode: true } });
      if (!statement || scopePartnerCompanyId && ["PREPARED", "VOIDED"].includes(statement.status)) throw new PartnerStatementNotFoundError();
      const allowed = from ? statement.status === from :
        statement.status === "AWAITING_PARTNER_REVIEW" || statement.status === "RESOLVED";
      if (!allowed) throw new PartnerStatementConflictError("The statement is no longer in the expected review state.");
      const updated = await tx.partnerStatement.updateMany({ where: { id: statementId, status: statement.status },
        data: action === "ISSUE" ? { status: "AWAITING_PARTNER_REVIEW", issuedAt: now } :
          action === "VOID" ? { status: "VOIDED" } :
          action === "DISPUTE" ? { status: "DISPUTED" } :
          action === "RESOLVE" ? { status: "RESOLVED" } :
          { status: "CLOSED", acceptedAt: now, closedAt: now } });
      if (updated.count !== 1) throw new PartnerStatementConflictError("The statement changed; reload it.");
      await tx.partnerStatementEvent.create({ data: { statementId, actorId, action,
        note: note?.trim() ?? null } });

      // The statement event trigger owns recipient selection and one notice per event.

      return tx.partnerStatement.findUniqueOrThrow({ where: { id: statementId }, select: statementView });
    });
  }
}
