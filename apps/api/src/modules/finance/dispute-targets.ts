import { effectiveCommercialSnapshot, latestCommercialRevision } from "../bookings/booking-commercial-snapshot.js";
import { database } from "../../database.js";
import { requestAccess } from "../../access-context.js";

export const disputeTargetTypes = ["BOOKING", "COLLECTION", "PAYMENT", "PAYOUT", "ADJUSTMENT", "STATEMENT", "STATEMENT_LINE", "WALLET_TOP_UP", "WALLET_OPERATION", "WALLET_PAYOUT"] as const;
export type CaseTarget = typeof disputeTargetTypes[number];
type Context = { id: string; partnerCompanyId: string; bookingId: string | null; label: string; path: string; details?: Record<string, unknown> | null };

export async function disputeTarget(type: CaseTarget, id: string): Promise<Context | null> {
  const access = requestAccess.getStore();
  if (access && !access.owner && access.bookingScope === "ASSIGNED" && !["BOOKING", "COLLECTION", "ADJUSTMENT", "PAYMENT", "PAYOUT"].includes(type)) return null;
  if (type === "BOOKING") {
    const b = await database.booking.findFirst({ where: { id, approvalStatus: { not: "DRAFT" } }, select: { partnerCompanyId: true, officialReference: true, leadGuestName: true, commercialSnapshot: true, commercialRevisions: latestCommercialRevision } });
    const commercial = b ? effectiveCommercialSnapshot(b) : null;
    return b ? { id, partnerCompanyId: b.partnerCompanyId, bookingId: id, label: `${b.officialReference ?? id} · ${b.leadGuestName} · ${commercial ? `${commercial.settlementAmount.toFixed(2)} ${commercial.settlementCurrencyCode}` : "—"}`, path: `/bookings?bookingId=${id}` } : null;
  }
  if (type === "COLLECTION") {
    const c = await database.bookingCustomerCollection.findUnique({ where: { id }, include: { booking: { select: { partnerCompanyId: true, officialReference: true } } } });
    return c ? { id, partnerCompanyId: c.booking.partnerCompanyId, bookingId: c.bookingId, label: `${c.booking.officialReference ?? c.bookingId} · ${c.signedAmount} ${c.currencyCode} · ${c.collector}`, path: `/bookings?bookingId=${c.bookingId}&tab=collections` } : null;
  }
  if (type === "PAYMENT" || type === "PAYOUT") {
    const t = await database.partnerMoneyTransfer.findFirst({
      where: { id, kind: type },
      include: {
        method: { select: { code: true, name: true } },
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        recordedBy: { select: { id: true, name: true, email: true } },
        booking: { select: { id: true, officialReference: true, leadGuestName: true } },
      },
    });
    return t ? {
      id,
      partnerCompanyId: t.partnerCompanyId,
      bookingId: t.bookingId,
      label: `${t.reference ?? type} · ${t.amount} ${t.currencyCode}`,
      path: `/finance?partnerId=${t.partnerCompanyId}&tab=transfers&transferId=${id}`,
      details: {
        targetType: type,
        id: t.id,
        kind: t.kind,
        amount: t.amount.toString(),
        currencyCode: t.currencyCode,
        methodCode: t.methodCode,
        methodName: t.method?.name ?? t.methodCode,
        occurredAt: t.occurredAt.toISOString(),
        createdAt: t.createdAt.toISOString(),
        reference: t.reference,
        note: t.note,
        receiptStorageKey: t.receiptStorageKey,
        partnerCompanyName: t.partnerCompany?.displayName ?? t.partnerCompany?.legalName ?? null,
        recordedByName: t.recordedBy?.name ?? null,
        bookingOfficialReference: t.booking?.officialReference ?? null,
        bookingLeadGuestName: t.booking?.leadGuestName ?? null,
      },
    } : null;
  }
  if (type === "ADJUSTMENT") {
    const e = await database.ledgerEntry.findFirst({
      where: { id, type: "MANUAL_ADJUSTMENT" },
      include: {
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        booking: { select: { id: true, officialReference: true, leadGuestName: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        reversal: { select: { id: true, postedAt: true } },
      },
    });
    return e ? {
      id,
      partnerCompanyId: e.partnerCompanyId,
      bookingId: e.bookingId,
      label: `${e.memo ?? type} · ${e.signedAmount} ${e.currencyCode}`,
      path: `/finance?partnerId=${e.partnerCompanyId}&tab=adjustments&entryId=${id}`,
      details: {
        targetType: "ADJUSTMENT",
        id: e.id,
        memo: e.memo,
        signedAmount: e.signedAmount.toString(),
        currencyCode: e.currencyCode,
        postedAt: e.postedAt.toISOString(),
        createdAt: e.createdAt.toISOString(),
        origin: e.origin,
        isReversed: Boolean(e.reversal),
        reversalId: e.reversal?.id ?? null,
        createdByName: e.createdBy?.name ?? null,
        partnerCompanyName: e.partnerCompany?.displayName ?? e.partnerCompany?.legalName ?? null,
        bookingOfficialReference: e.booking?.officialReference ?? null,
        bookingLeadGuestName: e.booking?.leadGuestName ?? null,
      },
    } : null;
  }
  if (type === "STATEMENT" || type === "STATEMENT_LINE") {
    const line = type === "STATEMENT_LINE" ? await database.partnerStatementLine.findUnique({
      where: { id },
      select: {
        id: true,
        statementId: true,
        bookingId: true,
        signedAmount: true,
        memo: true,
        type: true,
        postedAt: true,
        ledgerEntry: {
          select: {
            booking: { select: { officialReference: true, leadGuestName: true } },
          },
        },
      },
    }) : null;
    if (type === "STATEMENT_LINE" && !line) return null;
    const t = await database.partnerStatement.findFirst({
      where: { id: line?.statementId ?? id, issuedAt: { not: null }, status: { not: "VOIDED" } },
      include: {
        partnerCompany: { select: { id: true, legalName: true, displayName: true } },
        preparedBy: { select: { id: true, name: true } },
        _count: { select: { lines: true } },
      },
    });
    return t ? {
      id,
      partnerCompanyId: t.partnerCompanyId,
      bookingId: line?.bookingId ?? null,
      label: `${t.periodStart.toISOString().slice(0,10)} – ${t.periodEnd.toISOString().slice(0,10)} · ${line?.signedAmount ?? t.closingBalance} ${t.currencyCode}${line ? ` · ${line.ledgerEntry?.booking?.officialReference ?? line.bookingId?.slice(-8) ?? ""} · ${line.memo ?? ""}` : ""}`,
      path: `/statements?statementId=${t.id}&partnerId=${t.partnerCompanyId}`,
      details: {
        targetType: type,
        statementId: t.id,
        partnerCompanyId: t.partnerCompanyId,
        partnerCompanyName: t.partnerCompany?.displayName ?? t.partnerCompany?.legalName ?? null,
        currencyCode: t.currencyCode,
        periodStart: t.periodStart.toISOString(),
        periodEnd: t.periodEnd.toISOString(),
        openingBalance: t.openingBalance.toString(),
        closingBalance: t.closingBalance.toString(),
        status: t.status,
        preparedAt: t.preparedAt.toISOString(),
        issuedAt: t.issuedAt?.toISOString() ?? null,
        acceptedAt: t.acceptedAt?.toISOString() ?? null,
        closedAt: t.closedAt?.toISOString() ?? null,
        preparedByName: t.preparedBy?.name ?? null,
        lineCount: t._count.lines,
        line: line ? {
          id: line.id,
          signedAmount: line.signedAmount.toString(),
          type: line.type,
          postedAt: line.postedAt.toISOString(),
          memo: line.memo,
          bookingId: line.bookingId,
          bookingOfficialReference: line.ledgerEntry?.booking?.officialReference ?? null,
          bookingLeadGuestName: line.ledgerEntry?.booking?.leadGuestName ?? null,
        } : null,
      },
    } : null;
  }
  const partnerCompanyId = access?.partnerCompanyId ?? undefined;
  if (type === "WALLET_TOP_UP") {
    const t = await database.walletTopUpRequest.findFirst({
      where: { id, ...(partnerCompanyId ? { partnerCompanyId } : {}) },
      include: {
        wallet: { select: { partnerCompany: { select: { id: true, legalName: true, displayName: true } } } },
        methodRevision: { select: { name: true, kind: true } },
        receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
      },
    });
    return t ? {
      id,
      partnerCompanyId: t.partnerCompanyId,
      bookingId: null,
      label: `${t.reference} · ${t.amount} ${t.currencyCode} · ${t.status}`,
      path: `/wallets?partnerId=${t.partnerCompanyId}&itemId=${id}`,
      details: {
        targetType: "WALLET_TOP_UP",
        id: t.id,
        reference: t.reference,
        amount: t.amount.toString(),
        currencyCode: t.currencyCode,
        status: t.status,
        paymentDate: t.paymentDate?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
        note: t.note,
        creditedUsd: t.creditedUsd?.toString() ?? null,
        methodName: t.methodRevision?.name ?? null,
        methodKind: t.methodRevision?.kind ?? null,
        partnerCompanyName: t.wallet?.partnerCompany?.displayName ?? t.wallet?.partnerCompany?.legalName ?? null,
        receipt: t.receipt ? {
          id: t.receipt.id,
          originalFileName: t.receipt.originalFileName,
          mimeType: t.receipt.mimeType,
          byteSize: t.receipt.byteSize,
        } : null,
      },
    } : null;
  }
  if (type === "WALLET_PAYOUT") {
    const t = await database.walletPayoutRequest.findFirst({
      where: { id, ...(partnerCompanyId ? { partnerCompanyId } : {}) },
      include: {
        wallet: { select: { partnerCompany: { select: { id: true, legalName: true, displayName: true } } } },
        destinationRevision: {
          select: {
            maskedLabel: true,
            destination: { select: { label: true } },
          },
        },
        attempt: {
          include: {
            receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
          },
        },
      },
    });
    return t ? {
      id,
      partnerCompanyId: t.partnerCompanyId,
      bookingId: null,
      label: `${id.slice(-8)} · ${t.payoutAmount.toFixed(2)} ${t.payoutCurrency} · ${t.status}`,
      path: `/wallets?partnerId=${t.partnerCompanyId}&itemId=${id}`,
      details: {
        targetType: "WALLET_PAYOUT",
        id: t.id,
        payoutAmount: t.payoutAmount.toString(),
        payoutCurrency: t.payoutCurrency,
        sourceAmount: t.sourceAmount.toString(),
        sourceCurrency: t.sourceCurrency,
        feeAmount: t.feeAmount.toString(),
        fundingSource: t.fundingSource,
        status: t.status,
        note: t.note,
        createdAt: t.createdAt.toISOString(),
        partnerCompanyName: t.wallet?.partnerCompany?.displayName ?? t.wallet?.partnerCompany?.legalName ?? null,
        destinationLabel: t.destinationRevision?.destination?.label ?? t.destinationRevision?.maskedLabel ?? null,
        destinationMasked: t.destinationRevision?.maskedLabel ?? null,
        attempt: t.attempt ? {
          id: t.attempt.id,
          status: t.attempt.status,
          externalReference: t.attempt.externalReference,
          occurredAt: t.attempt.occurredAt?.toISOString() ?? null,
          paidAmount: t.attempt.paidAmount?.toString() ?? null,
          paidCurrency: t.attempt.paidCurrency ?? null,
          receipt: t.attempt.receipt ? {
            id: t.attempt.receipt.id,
            originalFileName: t.attempt.receipt.originalFileName,
            mimeType: t.attempt.receipt.mimeType,
            byteSize: t.attempt.receipt.byteSize,
          } : null,
        } : null,
      },
    } : null;
  }
  const t = await database.financialOperation.findFirst({
    where: { id, ...(partnerCompanyId ? { partnerCompanyId } : {}) },
    include: {
      wallet: { select: { partnerCompany: { select: { id: true, legalName: true, displayName: true } } } },
    },
  });
  return t ? {
    id,
    partnerCompanyId: t.partnerCompanyId,
    bookingId: null,
    label: `${t.action} · ${t.reason}`,
    path: `/wallets?partnerId=${t.partnerCompanyId}&itemId=${id}`,
    details: {
      targetType: "WALLET_OPERATION",
      id: t.id,
      action: t.action,
      reason: t.reason,
      businessKey: t.businessKey,
      sourceType: t.sourceType,
      sourceId: t.sourceId,
      createdAt: t.createdAt.toISOString(),
      partnerCompanyName: t.wallet?.partnerCompany?.displayName ?? t.wallet?.partnerCompany?.legalName ?? null,
      operationDetails: typeof t.details === "object" ? t.details : null,
    },
  } : null;
}

/** Search before the limit. Resolve again when opening; a selected option never grants access. */
export async function disputeTargetOptions(type: CaseTarget, partnerCompanyId: string, search: string) {
  const mode = "insensitive" as const;
  const exact = /^[0-9a-f-]{36}$/i.test(search);
  const contains = { contains: search, mode };
  let period: { start: Date; end: Date } | null = null;
  const date = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(search);
  if(date){const year=Number(date[1]),month=Number(date[2]),day=date[3]?Number(date[3]):1;const start=new Date(Date.UTC(year,month-1,day)),end=new Date(Date.UTC(year,month-1,day+(date[3]?1:0)));if(!date[3])end.setUTCMonth(end.getUTCMonth()+1);if(start.getUTCFullYear()===year && start.getUTCMonth()===month-1 && start.getUTCDate()===day)period={start,end};}
  let ids: { id: string }[];
  if (type === "BOOKING") ids = await database.booking.findMany({ where: { partnerCompanyId, approvalStatus: { not: "DRAFT" }, ...(search ? { OR: [{ officialReference: contains }, { leadGuestName: contains }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 30 });
  else if (type === "COLLECTION") ids = await database.bookingCustomerCollection.findMany({ where: { booking: { partnerCompanyId }, ...(search ? { OR: [{ reference: contains }, { booking: { officialReference: contains } }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { occurredAt: "desc" }, take: 30 });
  else if (type === "PAYMENT" || type === "PAYOUT") ids = await database.partnerMoneyTransfer.findMany({ where: { partnerCompanyId, kind: type, ...(search ? { OR: [{ reference: contains }, { note: contains }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { occurredAt: "desc" }, take: 30 });
  else if (type === "ADJUSTMENT") ids = await database.ledgerEntry.findMany({ where: { partnerCompanyId, type: "MANUAL_ADJUSTMENT", ...(search ? { OR: [{ memo: contains }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { postedAt: "desc" }, take: 30 });
  else if (type === "STATEMENT_LINE") ids = await database.partnerStatementLine.findMany({ where: { statement: { partnerCompanyId, issuedAt: { not: null }, status: { not: "VOIDED" } }, ...(search ? { OR: [{ memo: contains }, { ledgerEntry: { booking: { officialReference: contains } } }, { ledgerEntry: { booking: { leadGuestName: contains } } }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { postedAt: "desc" }, take: 30 });
  else if (type === "STATEMENT") ids = await database.partnerStatement.findMany({ where: { partnerCompanyId, issuedAt: { not: null }, status: { not: "VOIDED" }, ...(search ? exact ? { id: search } : period ? { periodStart: { lt: period.end }, periodEnd: { gt: period.start } } : /^[a-z]{3}$/i.test(search) ? { currencyCode: search.toUpperCase() } : { id: "00000000-0000-0000-0000-000000000000" } : {}) }, select: { id: true }, orderBy: { periodEnd: "desc" }, take: 30 });
  else if (type === "WALLET_TOP_UP") ids = await database.walletTopUpRequest.findMany({ where: { partnerCompanyId, ...(search ? { OR: [{ reference: contains }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 30 });
  else if (type === "WALLET_PAYOUT") ids = await database.walletPayoutRequest.findMany({ where: { partnerCompanyId, ...(search ? exact ? { id: search } : { status: contains } : {}) }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 30 });
  else ids = await database.financialOperation.findMany({ where: { partnerCompanyId, ...(search ? { OR: [{ action: contains }, { reason: contains }, ...(exact ? [{ id: search }] : [])] } : {}) }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 30 });
  const contexts = await Promise.all(ids.map(row => disputeTarget(type, row.id)));
  return contexts.filter((row): row is Context => row !== null);
}
