import { financePeriod, type FinancePeriodInput } from "@fourth-piramida/access";
import { database, databaseSchemaSql } from "../../database.js";
import { balance, cents, fail, json, money, requireWallet, signedCents, uuid, walletInstalled, type WalletTx } from "./wallet-core.js";
import { financeEligibility } from "./wallet-finance.js";
import { walletPolicy } from "./wallet-funding.js";
import { readDestinationDetails } from "./wallet-destination-details.js";

export async function walletSummary(partnerId: string) {
  if (!await walletInstalled()) return { installed: false };
  return database.$transaction(async tx => {
    const partner = await tx.partnerCompany.findUnique({ where: { id: uuid(partnerId) }, select: { id: true, legalName: true, status: true, negativeWalletWarningEnabled: true } });
    if (!partner) return fail("NOT_FOUND", "Partner not found.", 404);
    const [cash, wallet, policy, recoveries, pending, currencies, pendingCount, pendingDeductionsCount, tourProfits] = await Promise.all([
      balance(tx, partnerId), tx.partnerWallet.findUnique({ where: { partnerCompanyId: partnerId } }), walletPolicy(tx, partnerId),
      tx.walletRecoveryCase.findMany({ where: { partnerCompanyId: partnerId, status: "OPEN" }, orderBy: { createdAt: "asc" }, take: 50 }),
      tx.walletTopUpRequest.aggregate({ where: { partnerCompanyId: partnerId, status: "PENDING_REVIEW", currencyCode: "USD" }, _sum: { amount: true }, _count: true }),
      tx.settlementCurrency.findMany({ where: { OR: [{ isEnabled: true }, { ledgerEntries: { some: { partnerCompanyId: partnerId } } }] }, select: { code: true, displayName: true, isEnabled: true }, orderBy: { code: "asc" } }),
      tx.walletTopUpRequest.count({ where: { partnerCompanyId: partnerId, status: "PENDING_REVIEW" } }),
      tx.walletDeductionRequest.count({ where: { partnerCompanyId: partnerId, status: "AWAITING_PARTNER_CONFIRMATION" } }),
      tx.financialPosting.aggregate({
        where: {
          account: "WALLET",
          signedAmount: { gt: 0 },
          operation: {
            partnerCompanyId: partnerId,
            OR: [
              { action: "COMMERCIAL_SETTLEMENT_CREDIT" },
              { reason: { contains: "tour earnings", mode: "insensitive" } },
              { reason: { contains: "tour profit", mode: "insensitive" } },
            ],
          },
        },
        _sum: { signedAmount: true },
        _count: true,
      }),
    ]);
    const finance = [];
    for (const currency of currencies) { const f = await financeEligibility(tx, partnerId, currency.code); finance.push({ currency: currency.code, enabled: currency.isEnabled, eligible: money(f.eligible), blockingDebt: money(f.debt) }); }
    return json({ installed: true, warningActive: partner.negativeWalletWarningEnabled && cash.total < 0n, partner, status: wallet?.status ?? "ACTIVE", version: wallet?.version ?? 0, outgoingRestricted: partner.status !== "ACTIVE" || wallet?.status === "SUSPENDED" || recoveries.length > 0, total: money(cash.total), reserved: money(cash.reserved), available: money(cash.available), policy, recoveries, pendingTopUps: pendingCount, pendingDeductions: pendingDeductionsCount, pendingUsd: pending._sum.amount?.toFixed(2) ?? "0.00", tourProfitsTotal: tourProfits._sum.signedAmount ? money(signedCents(tourProfits._sum.signedAmount)) : "0.00", tourProfitsCount: tourProfits._count, finance, currencies });
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
export async function walletConfiguration(partnerId: string | null | undefined, admin: boolean) {
  await requireWallet();
  const validPartnerId = partnerId && partnerId !== "global" && partnerId !== "self" && partnerId !== "00000000-0000-0000-0000-000000000000" ? partnerId : null;
  const [methods, destinations, routes, admins, policy, currencies] = await Promise.all([
    database.walletPaymentMethod.findMany({ where: admin ? {} : { status: "PUBLISHED" }, include: { revisions: { orderBy: { version: "desc" }, take: 1 } }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 100 }),
    validPartnerId ? database.walletDestination.findMany({ where: { partnerCompanyId: validPartnerId }, include: { revisions: { select: { id: true, version: true, maskedLabel: true, currencies: true, status: true, verifiedAt: true, verificationNote: true, encryptedDetails: true }, orderBy: { version: "desc" }, take: 1 } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 }) : Promise.resolve([]),
    database.walletPayoutRoute.findMany({ where: admin ? {} : { isActive: true }, include: { revisions: { orderBy: { version: "desc" }, take: 1 } }, orderBy: { id: "asc" }, take: 100 }),
    admin ? database.user.findMany({ where: { suspendedAt: null, OR: [{ role: "PLATFORM_ADMIN" }, { role: "PLATFORM_STAFF", accessRole: { permissions: { has: "wallet.release" }, bookingScope: "ALL" }, emailVerified: true, mustChangePassword: false }], AND: [{ OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: new Date() } }] }] }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: 100 }) : Promise.resolve([]),
    walletPolicy(database, validPartnerId),
    database.settlementCurrency.findMany({ where: { isEnabled: true }, select: { code: true, displayName: true }, orderBy: { code: "asc" } }),
  ]);
  const maskedDestinations=destinations.map(d=>({...d,revisions:d.revisions.map(r=>{
    const {encryptedDetails,...masked}=r;
    let detailsReadable=false;
    try{readDestinationDetails(d.partnerCompanyId,r.id,encryptedDetails);detailsReadable=true;}catch{/* Only readiness is returned; protected data never leaves this service. */}
    return {...masked,detailsReadable};
  })}));
  return json({ methods: methods.map(m => admin ? m : { id: m.id, name: m.name, kind: m.kind, status: m.status, version: m.version, revisions: m.revisions }), destinations:maskedDestinations, routes, admins, policy, currencies });
}
export async function walletPartners(search: string, cursor: string | null, status = "ALL", limit = 100) {
  const takeSize = Math.max(1, Math.min(100, limit));
  const where = {
    ...(status === "ALL" ? {} : { status: status as "ACTIVE" | "PENDING_REVIEW" | "SUSPENDED" }),
    ...(search ? { OR: [{ legalName: { contains: search, mode: "insensitive" as const } }, { displayName: { contains: search, mode: "insensitive" as const } }] } : {}),
  };
  if (cursor && !await database.partnerCompany.findFirst({ where: { ...where, id: uuid(cursor) }, select: { id: true } })) fail("INVALID_CURSOR", "The Partner list changed. Start a fresh search.");
  const [rows, total] = await Promise.all([
    database.partnerCompany.findMany({ where, select: { id: true, legalName: true, displayName: true, status: true }, orderBy: [{ displayName: "asc" }, { legalName: "asc" }, { id: "asc" }], take: takeSize + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
    database.partnerCompany.count({ where }),
  ]);
  return { items: rows.slice(0, takeSize).map(p => ({ ...p, displayName: p.displayName || p.legalName })), total, nextCursor: rows.length > takeSize ? rows[takeSize - 1]!.id : null };
}

export async function walletFinanceEntries(partnerId: string, kind: "credit" | "debt" | "recoverable", search: string, cursor: string | null) {
  const where = { partnerCompanyId: uuid(partnerId), signedAmount: kind === "debt" ? { gt: 0 } : { lt: 0 }, reversal: { is: null },
    ...(kind === "recoverable" ? { type: { in: ["MANUAL_ADJUSTMENT" as const, "PARTNER_PAYMENT" as const] }, walletSourceAllocations: { some: { state: "CONSUMED", sourceType: { in: ["TRANSFER", "PAYOUT"] } } } } : {}),
    ...(search ? { OR: [{ memo: { contains: search, mode: "insensitive" as const } }, { booking: { officialReference: { contains: search, mode: "insensitive" as const } } }, ...(/^[0-9a-f-]{36}$/i.test(search) ? [{ id: search }] : [])] } : {}) };
  if (cursor && !await database.ledgerEntry.findFirst({ where: { ...where, id: uuid(cursor) }, select: { id: true } })) fail("INVALID_CURSOR", "This Finance search changed. Start again.");
  const rows = await database.ledgerEntry.findMany({ where, select: { id: true, type: true, signedAmount: true, currencyCode: true, memo: true, bookingId: true, postedAt: true, booking: { select: { officialReference: true } } }, orderBy: [{ postedAt: "desc" }, { id: "desc" }], take: 26, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  return json({ items: rows.slice(0, 25), nextCursor: rows.length > 25 ? rows[24]!.id : null });
}
const resources = ["all", "top-ups", "payouts", "transactions", "reservations", "activity", "recoveries", "deductions", "profits"] as const;

export async function enrichWalletReservations(
  tx: WalletTx,
  partnerId: string,
  reservations: Array<{
    id: string;
    partnerCompanyId: string;
    sourceType: string;
    sourceId: string;
    amount: unknown;
    status: string;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }>
) {
  if (!reservations.length) return [];
  const resvIds = reservations.map(r => r.id);

  const events = await tx.walletReservationEvent.findMany({
    where: { reservationId: { in: resvIds } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  const actorIds = [...new Set(events.map(e => e.actorId).filter(Boolean) as string[])];
  const actors = actorIds.length
    ? await tx.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } })
    : [];
  const actorMap = new Map(actors.map(a => [a.id, a]));

  const eventsByResvId = new Map<string, Array<{
    id: string;
    action: string;
    beforeAmount: string;
    afterAmount: string;
    actorId: string | null;
    actorName: string | null;
    reason: string;
    createdAt: string;
  }>>();

  for (const e of events) {
    const list = eventsByResvId.get(e.reservationId) ?? [];
    list.push({
      id: e.id,
      action: e.action,
      beforeAmount: money(cents(String(e.beforeAmount), true)),
      afterAmount: money(cents(String(e.afterAmount), true)),
      actorId: e.actorId,
      actorName: e.actorId ? actorMap.get(e.actorId)?.name ?? null : null,
      reason: e.reason,
      createdAt: e.createdAt.toISOString(),
    });
    eventsByResvId.set(e.reservationId, list);
  }

  const directBookingIds = reservations.filter(r => r.sourceType === "BOOKING").map(r => r.sourceId);
  const amendmentIds = reservations.filter(r => r.sourceType === "AMENDMENT").map(r => r.sourceId);
  const payoutIds = reservations.filter(r => r.sourceType === "PAYOUT").map(r => r.sourceId);

  const [amendments, payouts] = await Promise.all([
    amendmentIds.length
      ? tx.bookingAmendment.findMany({
          where: { id: { in: amendmentIds } },
          select: { id: true, bookingId: true, requestReason: true, status: true, requestedByName: true, requestedAt: true },
        })
      : [],
    payoutIds.length
      ? tx.walletPayoutRequest.findMany({
          where: { id: { in: payoutIds } },
          include: { destinationRevision: { select: { maskedLabel: true, status: true } } },
        })
      : [],
  ]);

  const amendmentMap = new Map(amendments.map(a => [a.id, a]));
  const payoutMap = new Map(payouts.map(p => [p.id, p]));

  const allBookingIds = [
    ...new Set([
      ...directBookingIds,
      ...amendments.map(a => a.bookingId).filter(Boolean),
    ]),
  ];

  const bookings = allBookingIds.length
    ? await tx.booking.findMany({
        where: { id: { in: allBookingIds } },
        select: {
          id: true,
          officialReference: true,
          serviceDate: true,
          departureLocalTime: true,
          pickupLocalTime: true,
          adultCount: true,
          childCount: true,
          infantCount: true,
          leadGuestName: true,
          pickupHotelName: true,
          roomNumber: true,
          exceptionStatus: true,
          product: { select: { id: true, name: true } },
          commercialSnapshot: { select: { settlementCurrencyCode: true } },
          exceptionCases: {
            where: { status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } },
            orderBy: { requestedAt: "desc" },
            take: 1,
            select: {
              status: true,
              finalAmount: true,
              decisionReason: true,
              requestNote: true,
              affectedAdultCount: true,
              affectedChildCount: true,
              affectedInfantCount: true,
              policySnapshot: true,
            },
          },
        },
      })
    : [];

  const bookingMap = new Map(bookings.map(b => [b.id, b]));

  return reservations.map(r => {
    const resvEvents = eventsByResvId.get(r.id) ?? [];
    const releaseEvent = [...resvEvents].reverse().find(e => e.action === "RELEASE");
    const reserveEvent = resvEvents.find(e => e.action === "RESERVE");
    const captureEvent = resvEvents.find(e => e.action === "CAPTURE");

    let linkedBookingId: string | null = null;
    let amendmentInfo: (typeof amendments)[0] | undefined;

    if (r.sourceType === "BOOKING") {
      linkedBookingId = r.sourceId;
    } else if (r.sourceType === "AMENDMENT") {
      amendmentInfo = amendmentMap.get(r.sourceId);
      linkedBookingId = amendmentInfo?.bookingId ?? null;
    }

    const booking = linkedBookingId ? bookingMap.get(linkedBookingId) : undefined;
    const payout = r.sourceType === "PAYOUT" ? payoutMap.get(r.sourceId) : undefined;

    const amountStr = money(cents(String(r.amount), true));
    const originalAmountStr = reserveEvent ? reserveEvent.afterAmount : amountStr;
    const displayAmount = r.status === "ACTIVE" ? amountStr : (originalAmountStr !== "0.00" ? originalAmountStr : amountStr);

    let impactAvailable = "0.00";
    let impactReserved = "0.00";
    let impactTotal = "0.00";

    if (r.status === "RELEASED") {
      impactAvailable = originalAmountStr;
      impactReserved = `-${originalAmountStr}`;
      impactTotal = "0.00";
    } else if (r.status === "ACTIVE") {
      impactAvailable = `-${amountStr}`;
      impactReserved = amountStr;
      impactTotal = "0.00";
    } else if (r.status === "CAPTURED") {
      impactAvailable = "0.00";
      impactReserved = `-${originalAmountStr}`;
      impactTotal = `-${originalAmountStr}`;
    }

    const balanceSnapshot = {
      before: {
        available: "—",
        reserved: "—",
        total: "—",
      },
      impact: {
        available: impactAvailable,
        reserved: impactReserved,
        total: impactTotal,
      },
      after: {
        available: "—",
        reserved: "—",
        total: "—",
      },
    };

    const latestException = booking?.exceptionCases?.[0];
    const snapCounts = latestException?.policySnapshot as
      | {
          beforeCounts?: { adultCount?: number; childCount?: number; infantCount?: number };
          counts?: { adultCount?: number; childCount?: number; infantCount?: number };
        }
      | null
      | undefined;
    const originalAdults =
      snapCounts?.beforeCounts?.adultCount ??
      snapCounts?.counts?.adultCount ??
      latestException?.affectedAdultCount ??
      booking?.adultCount ??
      0;
    const originalChildren =
      snapCounts?.beforeCounts?.childCount ??
      snapCounts?.counts?.childCount ??
      latestException?.affectedChildCount ??
      booking?.childCount ??
      0;
    const originalInfants =
      snapCounts?.beforeCounts?.infantCount ??
      snapCounts?.counts?.infantCount ??
      latestException?.affectedInfantCount ??
      booking?.infantCount ??
      0;
    const resolvedAdults = (booking?.adultCount && booking.adultCount > 0)
      ? booking.adultCount
      : originalAdults;
    const resolvedChildren = (booking?.childCount && booking.childCount > 0)
      ? booking.childCount
      : originalChildren;
    const resolvedInfants = (booking?.infantCount && booking.infantCount > 0)
      ? booking.infantCount
      : originalInfants;

    const isCancelledBooking = booking?.exceptionStatus === "CANCELLED" || Boolean(latestException);
    const cancellationFee = latestException?.finalAmount != null ? money(cents(String(latestException.finalAmount), true)) : null;
    const cancellationReason = latestException?.decisionReason || latestException?.requestNote || null;
    const cancellationStatus = latestException?.status || null;

    return {
      ...r,
      section: "reservations",
      amount: displayAmount,
      originalReservedAmount: originalAmountStr,
      currencyCode: "USD",
      reference: booking?.officialReference ? `RES-${booking.officialReference}` : `RES-${r.id.slice(0, 8)}`,
      bookingOfficialReference: booking?.officialReference ?? null,
      bookingId: booking?.id ?? null,
      tourTitle: booking?.product?.name ?? null,
      serviceDate: booking?.serviceDate ? booking.serviceDate.toISOString().slice(0, 10) : null,
      departureLocalTime: booking?.departureLocalTime ?? null,
      pickupLocalTime: booking?.pickupLocalTime ?? null,
      adultCount: resolvedAdults,
      childCount: resolvedChildren,
      infantCount: resolvedInfants,
      originalAdults,
      originalChildren,
      originalInfants,
      isCancelledBooking,
      cancellationFee,
      cancellationFeeCurrency: booking?.commercialSnapshot?.settlementCurrencyCode || "USD",
      cancellationReason,
      cancellationStatus,
      leadGuestName: booking?.leadGuestName ?? null,
      pickupHotelName: booking?.pickupHotelName ?? null,
      roomNumber: booking?.roomNumber ?? null,
      amendmentReason: amendmentInfo?.requestReason ?? null,
      amendmentStatus: amendmentInfo?.status ?? null,
      payoutDestination: payout?.destinationRevision?.maskedLabel ?? null,
      releasedAt: releaseEvent?.createdAt ?? null,
      releaseReason: releaseEvent?.reason ?? null,
      releaseActorName: releaseEvent?.actorName ?? null,
      reservedAt: reserveEvent?.createdAt ?? r.createdAt.toISOString(),
      capturedAt: captureEvent?.createdAt ?? null,
      events: resvEvents,
      balanceSnapshot,
    };
  });
}

export async function enrichFinancialOperations(
  tx: WalletTx,
  partnerId: string,
  operations: Array<{
    id: string;
    action: string;
    sourceType: string;
    sourceId: string;
    actorId: string | null;
    details: unknown;
    reversalOfId?: string | null;
    reason?: string | null;
    postings: Array<{ bookingId: string | null; account: string; signedAmount: unknown; currencyCode: string }>;
  }>
) {
  if (!operations.length) return [];

  const receiptIds = operations.flatMap(o => {
    const d = o.details as { receiptId?: string } | null;
    return d?.receiptId ? [d.receiptId] : [];
  });

  const opTopUpIds = operations
    .filter(o => ["WALLET_TOP_UP", "TOP_UP", "WALLET_TOPUP"].includes(o.sourceType) && o.sourceId)
    .map(o => o.sourceId);
  const opPayoutIds = operations
    .filter(o => ["WALLET_PAYOUT", "PAYOUT"].includes(o.sourceType) && o.sourceId)
    .map(o => o.sourceId);
  const opBookingIds = operations
    .filter(o => ["BOOKING", "BOOKING_CAPTURE"].includes(o.sourceType) && o.sourceId)
    .map(o => o.sourceId)
    .concat(operations.flatMap(o => o.postings.filter(p => p.bookingId).map(p => p.bookingId!)));
  const opActorIds = operations.map(o => o.actorId).filter(Boolean) as string[];
  const opMoneyTransferIds = operations
    .filter(o => ["PARTNER_MONEY_TRANSFER", "FINANCE_TRANSFER"].includes(o.sourceType) && o.sourceId)
    .map(o => o.sourceId);
  const reversalOfIds = operations
    .map(o => o.reversalOfId)
    .filter(Boolean) as string[];

  const [receipts, linkedTopUps, linkedPayouts, linkedBookings, linkedActors, linkedTransfers, linkedOriginalOps] = await Promise.all([
    receiptIds.length
      ? tx.financeReceipt.findMany({
          where: { partnerCompanyId: partnerId, id: { in: receiptIds }, claimedAt: { not: null } },
          select: { id: true, originalFileName: true, mimeType: true, byteSize: true },
        })
      : [],
    opTopUpIds.length
      ? tx.walletTopUpRequest.findMany({
          where: { id: { in: opTopUpIds } },
          include: {
            methodRevision: true,
            receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
          },
        })
      : [],
    opPayoutIds.length
      ? tx.walletPayoutRequest.findMany({
          where: { id: { in: opPayoutIds } },
          include: {
            destinationRevision: { select: { maskedLabel: true, status: true } },
            attempt: {
              include: {
                receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } },
              },
            },
          },
        })
      : [],
    opBookingIds.length
      ? await tx.booking.findMany({
          where: { id: { in: opBookingIds } },
          select: {
            id: true,
            officialReference: true,
            serviceDate: true,
            departureLocalTime: true,
            pickupLocalTime: true,
            adultCount: true,
            childCount: true,
            infantCount: true,
            leadGuestName: true,
            pickupHotelName: true,
            roomNumber: true,
            exceptionStatus: true,
            product: { select: { id: true, name: true } },
            commercialSnapshot: {
              select: {
                settlementAmount: true,
                settlementCurrencyCode: true,
                finalUsdAmount: true,
                unitsPerUsd: true,
              },
            },
            customerCollections: {
              where: { collector: "FOURTH_PIRAMIDA", kind: "PAYMENT" },
              select: { signedAmount: true, currencyCode: true },
            },
            exceptionCases: {
              where: { status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } },
              orderBy: { requestedAt: "desc" },
              take: 1,
              select: {
                status: true,
                finalAmount: true,
                decisionReason: true,
                requestNote: true,
                affectedAdultCount: true,
                affectedChildCount: true,
                affectedInfantCount: true,
                policySnapshot: true,
              },
            },
          },
        })
      : [],
    opActorIds.length
      ? tx.user.findMany({
          where: { id: { in: opActorIds } },
          select: { id: true, name: true, email: true },
        })
      : [],
    opMoneyTransferIds.length
      ? tx.partnerMoneyTransfer.findMany({
          where: { id: { in: opMoneyTransferIds } },
          include: { method: true },
        })
      : [],
    reversalOfIds.length
      ? tx.financialOperation.findMany({
          where: { id: { in: reversalOfIds } },
          select: { id: true, details: true, createdAt: true, action: true, reason: true },
        })
      : [],
  ]);

  const missingOps = operations.filter(o => !(o.details as Record<string, unknown> | null)?.["balanceSnapshot"]);
  let balanceBeforeMap = new Map<string, string>();
  if (missingOps.length > 0) {
    const missingOpIds = missingOps.map(o => o.id);
    const rows = await tx.$queryRawUnsafe<Array<{ id: string; balance_before: string }>>(
      `SELECT 
         fo.id,
         COALESCE(
           (
             SELECT SUM(fp.signed_amount::numeric)
             FROM ${databaseSchemaSql}.financial_postings fp
             JOIN ${databaseSchemaSql}.financial_operations fo_prior ON fp.operation_id = fo_prior.id
             WHERE fo_prior.partner_company_id = fo.partner_company_id
               AND fp.account = 'WALLET'
               AND (fo_prior.created_at < fo.created_at OR (fo_prior.created_at = fo.created_at AND fo_prior.id < fo.id))
           ),
           0
         )::text AS balance_before
       FROM ${databaseSchemaSql}.financial_operations fo
       WHERE fo.id = ANY($1::uuid[])`,
      missingOpIds
    );
    balanceBeforeMap = new Map(rows.map(r => [r.id, r.balance_before]));
  }

  return operations.map(o => {
    const details = { ...((o.details as Record<string, unknown>) || {}) };
    const payout = linkedPayouts.find(p => p.id === o.sourceId);
    if (!details["balanceSnapshot"]) {
      const beforeStr = balanceBeforeMap.get(o.id) ?? "0.00";
      const beforeCents = signedCents(beforeStr);
      const walletLines = o.postings.filter(p => p.account === "WALLET");
      const impactCents = walletLines.reduce((acc, p) => acc + signedCents(String(p.signedAmount)), 0n);
      const afterCents = beforeCents + impactCents;

      let reservedBefore = 0n;
      let reservedImpact = 0n;
      if (o.action === "BOOKING_CAPTURE" || o.action === "PAYOUT_PAID" && payout?.fundingSource === "WALLET") {
        reservedBefore = -impactCents;
        reservedImpact = impactCents;
      }
      const reservedAfter = reservedBefore + reservedImpact;
      const availableBefore = beforeCents - reservedBefore;
      const availableImpact = impactCents - reservedImpact;
      const availableAfter = afterCents - reservedAfter;

      details["balanceSnapshot"] = {
        before: {
          available: money(availableBefore),
          reserved: money(reservedBefore),
          total: money(beforeCents),
        },
        impact: {
          available: money(availableImpact),
          reserved: money(reservedImpact),
          total: money(impactCents),
        },
        after: {
          available: money(availableAfter),
          reserved: money(reservedAfter),
          total: money(afterCents),
        },
        historicalFallback: true,
      };
    }
    const topUp = linkedTopUps.find(t => t.id === o.sourceId);
    if (o.action === "PAYOUT_PAID" && payout?.fundingSource === "WALLET" && details["balanceSnapshotVersion"] !== 2) {
      const stored = details["balanceSnapshot"] as { before: { total: string; reserved: string; available: string }; impact: { total: string; reserved: string; available: string }; after: { total: string; reserved: string; available: string } };
      if (stored?.before && stored.impact && stored.after) {
        const released = cents(payout.sourceAmount), held = signedCents(stored.before.reserved) - released;
        if (held >= 0n) details["balanceSnapshot"] = { ...stored,
          impact: { ...stored.impact, reserved: money(-released), available: money(signedCents(stored.impact.total) + released) },
          after: { ...stored.after, reserved: money(held), available: money(signedCents(stored.after.total) - held) },
          readReconciliation: "PAYOUT_HOLD_CAPTURE", originalSnapshot: stored };
      }
    }
    const booking = linkedBookings.find(b => b.id === o.sourceId || o.postings.some(p => p.bookingId === b.id));
    const actor = linkedActors.find(a => a.id === o.actorId);
    const origOp = linkedOriginalOps.find(orig => orig.id === o.reversalOfId);
    const origDetails = origOp?.details as Record<string, unknown> | undefined;
    const transfer = linkedTransfers.find(t => t.id === o.sourceId);

    const ref =
      (details["reference"] as string | undefined) ||
      (origDetails?.["reference"] as string | undefined) ||
      transfer?.reference ||
      topUp?.reference ||
      payout?.attempt?.externalReference ||
      booking?.officialReference ||
      undefined;

    const detailReceiptId = details["receiptId"] as string | undefined;
    const receipt =
      (detailReceiptId ? receipts.find(r => r.id === detailReceiptId) : undefined) ||
      topUp?.receipt ||
      payout?.attempt?.receipt ||
      undefined;

    const receiptId =
      receipt?.id ||
      detailReceiptId ||
      topUp?.receiptId ||
      payout?.attempt?.receiptId ||
      undefined;

    const latestException = booking?.exceptionCases?.[0];
    const snapCounts = latestException?.policySnapshot as
      | {
          beforeCounts?: { adultCount?: number; childCount?: number; infantCount?: number };
          counts?: { adultCount?: number; childCount?: number; infantCount?: number };
        }
      | null
      | undefined;

    const originalAdults =
      snapCounts?.beforeCounts?.adultCount ??
      snapCounts?.counts?.adultCount ??
      latestException?.affectedAdultCount ??
      booking?.adultCount ??
      0;
    const originalChildren =
      snapCounts?.beforeCounts?.childCount ??
      snapCounts?.counts?.childCount ??
      latestException?.affectedChildCount ??
      booking?.childCount ??
      0;
    const originalInfants =
      snapCounts?.beforeCounts?.infantCount ??
      snapCounts?.counts?.infantCount ??
      latestException?.affectedInfantCount ??
      booking?.infantCount ??
      0;

    const resolvedAdults = (booking?.adultCount && booking.adultCount > 0)
      ? booking.adultCount
      : originalAdults;
    const resolvedChildren = (booking?.childCount && booking.childCount > 0)
      ? booking.childCount
      : originalChildren;
    const resolvedInfants = (booking?.infantCount && booking.infantCount > 0)
      ? booking.infantCount
      : originalInfants;

    const isCancelledBooking = booking?.exceptionStatus === "CANCELLED" || Boolean(latestException);
    const cancellationFee = latestException?.finalAmount != null ? money(cents(String(latestException.finalAmount), true)) : null;
    const cancellationReason = latestException?.decisionReason || latestException?.requestNote || null;
    const cancellationStatus = latestException?.status || null;

    return {
      ...o,
      details,
      reference: ref,
      methodRevision: topUp?.methodRevision
        ? { name: topUp.methodRevision.name, currencies: topUp.methodRevision.currencies }
        : undefined,
      destinationRevision: payout?.destinationRevision
        ? { maskedLabel: payout.destinationRevision.maskedLabel }
        : undefined,
      receipt,
      receiptId,
      bookingOfficialReference: booking?.officialReference,
      bookingId: booking?.id,
      tourTitle: booking?.product?.name,
      serviceDate: booking?.serviceDate ? booking.serviceDate.toISOString().slice(0, 10) : null,
      departureLocalTime: booking?.departureLocalTime ?? null,
      pickupLocalTime: booking?.pickupLocalTime ?? null,
      adultCount: resolvedAdults,
      childCount: resolvedChildren,
      infantCount: resolvedInfants,
      originalAdults,
      originalChildren,
      originalInfants,
      isCancelledBooking,
      cancellationFee,
      cancellationFeeCurrency: booking?.commercialSnapshot?.settlementCurrencyCode || "USD",
      cancellationReason,
      cancellationStatus,
      leadGuestName: booking?.leadGuestName ?? null,
      pickupHotelName: booking?.pickupHotelName ?? null,
      roomNumber: booking?.roomNumber ?? null,
      wholesaleAmount: booking?.commercialSnapshot?.settlementAmount != null ? String(booking.commercialSnapshot.settlementAmount) : null,
      wholesaleCurrency: booking?.commercialSnapshot?.settlementCurrencyCode || "USD",
      fxRate: (details["fx"] as { unitsPerUsd?: string } | undefined)?.unitsPerUsd || (booking?.commercialSnapshot?.unitsPerUsd != null ? String(booking.commercialSnapshot.unitsPerUsd) : null),
      commercialSettlementAmount: (details["amount"] as string | undefined) || null,
      guestCollectionAmount: booking?.customerCollections && booking.customerCollections.length > 0
        ? booking.customerCollections.reduce((sum, c) => sum + Number(c.signedAmount || 0), 0).toFixed(2)
        : null,
      guestCollectionCurrency: booking?.customerCollections?.[0]?.currencyCode || "USD",
      actorName: actor?.name || undefined,
      amount: topUp?.amount != null ? String(topUp.amount) : payout?.sourceAmount != null ? String(payout.sourceAmount) : undefined,
      currencyCode: topUp?.currencyCode || payout?.sourceCurrency || undefined,
      creditedUsd: topUp?.creditedUsd != null ? String(topUp.creditedUsd) : undefined,
      status: topUp?.status || payout?.status || (o.action === "TOP_UP_APPROVED" ? "APPROVED" : undefined),
      sourceAmount: payout?.sourceAmount != null ? String(payout.sourceAmount) : undefined,
      sourceCurrency: payout?.sourceCurrency || undefined,
      payoutAmount: payout?.payoutAmount != null ? String(payout.payoutAmount) : undefined,
      payoutCurrency: payout?.payoutCurrency || undefined,
      feeAmount: payout?.feeAmount != null ? String(payout.feeAmount) : undefined,
      fundingSource: payout?.fundingSource || undefined,
      note: topUp?.note || payout?.note || undefined,
      review: (topUp?.review as Record<string, unknown> | undefined) || details,
      originalPaymentDate: origOp?.createdAt ? origOp.createdAt.toISOString() : null,
      transferMethod: transfer?.method?.name || (details["methodCode"] as string | undefined) || transfer?.methodCode || null,
      section: "transactions",
    };
  });
}

export async function walletPage(partnerId: string, resource: string, cursor: string | null, status: string | null, limit = 25, search = "", periodInput: FinancePeriodInput = {}) {
  await requireWallet();
  if (!(resources as readonly string[]).includes(resource)) return fail("NOT_FOUND", "Wallet section not found.", 404);
  const size = Math.max(1, Math.min(100, limit));
  const period = financePeriod(periodInput);

  return database.$transaction(async tx => {
    // -------------------------------------------------------------------------
    // Unified Resource: "all" combines all movements across all wallet sections
    // -------------------------------------------------------------------------
    if (resource === "all") {
      const searchParam = search.trim() ? '%' + search.trim().toLowerCase().replace(/[\\%_]/g, c => '\\' + c) + '%' : null;
      const values: unknown[] = [partnerId];
      let searchClause = '';
      if (searchParam) {
        values.push(searchParam);
        searchClause = ' AND (lower(search_text) LIKE $' + values.length + ')';
      }

      const unionQuery = `
        SELECT t.id, 'transactions'::text AS section, t.created_at,
               lower(concat_ws(' ', t.created_at::text, t.action, t.reason, t.details::text, t.source_id::text, t.id::text,
                 (SELECT string_agg(concat_ws(' ', b.official_reference, (SELECT p.name FROM ${databaseSchemaSql}.products p WHERE p.id = b.product_id)), ' ') FROM ${databaseSchemaSql}.bookings b
                  WHERE b.id = t.source_id OR EXISTS (SELECT 1 FROM ${databaseSchemaSql}.financial_postings p WHERE p.operation_id = t.id AND p.booking_id = b.id)),
                 (SELECT u.reference FROM ${databaseSchemaSql}.wallet_top_up_requests u WHERE u.partner_company_id = t.partner_company_id AND (u.id = t.source_id OR u.decision_operation_id = t.id) LIMIT 1),
                 (SELECT a.external_reference FROM ${databaseSchemaSql}.wallet_payment_attempts a WHERE a.payout_request_id = t.source_id))) AS search_text
        FROM ${databaseSchemaSql}."financial_operations" t
        WHERE t.partner_company_id = $1::uuid
        UNION ALL
        SELECT t.id, 'top-ups'::text AS section, t.created_at,
               lower(concat_ws(' ', t.created_at::text, t.reference, t.note, t.review::text, t.amount::text, t.id::text)) AS search_text
        FROM ${databaseSchemaSql}."wallet_top_up_requests" t
        WHERE t.partner_company_id = $1::uuid
          AND t.status IN ('PENDING_REVIEW', 'APPROVED')
          AND NOT EXISTS (
            SELECT 1 FROM ${databaseSchemaSql}."financial_operations" fo
            WHERE fo.partner_company_id = t.partner_company_id
              AND (fo.id = t.decision_operation_id OR fo.source_id = t.id OR (fo.details->>'topUpId') = t.id::text)
          )
        UNION ALL
        SELECT t.id, 'payouts'::text AS section, t.created_at,
               lower(concat_ws(' ', t.created_at::text, t.note, t.terms::text, t.source_amount::text, t.id::text,
                 (SELECT a.external_reference FROM ${databaseSchemaSql}.wallet_payment_attempts a WHERE a.payout_request_id = t.id))) AS search_text
        FROM ${databaseSchemaSql}."wallet_payout_requests" t
        WHERE t.partner_company_id = $1::uuid
          AND t.status NOT IN ('CANCELLED', 'FAILED')
          AND NOT EXISTS (
            SELECT 1 FROM ${databaseSchemaSql}."financial_operations" fo
            WHERE fo.partner_company_id = t.partner_company_id
              AND (fo.source_id = t.id OR (fo.details->>'payoutId') = t.id::text)
          )
        UNION ALL
        SELECT t.id, 'reservations'::text AS section, t.created_at,
               lower(concat_ws(' ', t.created_at::text, t.source_type, t.source_id::text, t.amount::text, t.id::text,
                 (SELECT string_agg(concat_ws(' ', b.official_reference, (SELECT p.name FROM ${databaseSchemaSql}.products p WHERE p.id = b.product_id)), ' ') FROM ${databaseSchemaSql}.bookings b
                  WHERE b.id = t.source_id OR EXISTS (SELECT 1 FROM ${databaseSchemaSql}.booking_amendments a WHERE a.id = t.source_id AND a.booking_id = b.id)))) AS search_text
        FROM ${databaseSchemaSql}."wallet_reservations" t
        WHERE t.partner_company_id = $1::uuid
          AND t.status = 'ACTIVE'
          AND t.source_type <> 'PAYOUT'
        UNION ALL
        SELECT t.id, 'recoveries'::text AS section, t.created_at,
               lower(concat_ws(' ', t.created_at::text, t.reason, t.source_key, t.outstanding_usd::text, t.id::text)) AS search_text
        FROM ${databaseSchemaSql}."wallet_recovery_cases" t
        WHERE t.partner_company_id = $1::uuid
          AND t.status = 'OPEN'
          AND t.outstanding_usd > 0
          AND NOT EXISTS (
            SELECT 1 FROM ${databaseSchemaSql}."financial_operations" fo
            WHERE fo.partner_company_id = t.partner_company_id
              AND (fo.source_id = t.id OR (fo.details->>'recoveryCaseId') = t.id::text)
          )
        UNION ALL
        SELECT t.id, 'deductions'::text AS section, t.created_at,
               lower(concat_ws(' ', t.created_at::text, t.reference, t.reason, t.amount::text, t.id::text)) AS search_text
        FROM ${databaseSchemaSql}."wallet_deduction_requests" t
        WHERE t.partner_company_id = $1::uuid
          AND t.status IN ('AWAITING_PARTNER_CONFIRMATION', 'REJECTED')
          AND NOT EXISTS (
            SELECT 1 FROM ${databaseSchemaSql}."financial_operations" fo
            WHERE fo.partner_company_id = t.partner_company_id
              AND (fo.id = t.decision_operation_id OR fo.source_id = t.id)
          )
      `;

      if (period.from && period.to) { values.push(period.from.toISOString(),period.to.toISOString()); searchClause += " AND u.created_at >= $"+(values.length-1)+"::timestamptz AND u.created_at < $"+values.length+"::timestamptz"; }
      const countSql = `SELECT count(*)::int AS total FROM (${unionQuery}) u WHERE 1=1 ${searchClause}`;
      const countRes = await tx.$queryRawUnsafe<{ total: number }[]>(countSql, ...values);
      const total = countRes[0]?.total ?? 0;

      let paginationPredicate = '';
      if (cursor) {
        const anchorSql = `SELECT created_at, id FROM (${unionQuery}) u WHERE id = $${values.length + 1}::uuid ${searchClause} LIMIT 1`;
        const anchors = await tx.$queryRawUnsafe<{ created_at: Date; id: string }[]>(anchorSql, ...values, cursor);
        if (!anchors[0]) fail("INVALID_CURSOR", "This wallet page changed. Start from the latest activity.");
        if (anchors[0]) {
          values.push(anchors[0].created_at, anchors[0].id);
          paginationPredicate = ` AND (u.created_at, u.id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`;
        }
      }

      const fetchSql = `
        SELECT u.id, u.section, u.created_at
        FROM (${unionQuery}) u
        WHERE 1=1 ${searchClause} ${paginationPredicate}
        ORDER BY u.created_at DESC, u.id DESC
        LIMIT ${size + 1}
      `;
      const idRows = await tx.$queryRawUnsafe<{ id: string; section: string; created_at: Date }[]>(fetchSql, ...values);
      const pageIds = idRows.slice(0, size);

      const opIds = pageIds.filter(r => r.section === "transactions").map(r => r.id);
      const topUpIds = pageIds.filter(r => r.section === "top-ups").map(r => r.id);
      const payoutIds = pageIds.filter(r => r.section === "payouts").map(r => r.id);
      const resvIds = pageIds.filter(r => r.section === "reservations").map(r => r.id);
      const recovIds = pageIds.filter(r => r.section === "recoveries").map(r => r.id);
      const deductionIds = pageIds.filter(r => r.section === "deductions").map(r => r.id);

      const [rawOps, topUps, payouts, rawReservations, recoveries, deductions] = await Promise.all([
        opIds.length ? tx.financialOperation.findMany({ where: { id: { in: opIds } }, include: { postings: true } }) : [],
        topUpIds.length ? tx.walletTopUpRequest.findMany({ where: { id: { in: topUpIds } }, include: { methodRevision: true, receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } }) : [],
        payoutIds.length ? tx.walletPayoutRequest.findMany({ where: { id: { in: payoutIds } }, include: { attempt: { include: { receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } }, destinationRevision: { select: { maskedLabel: true, status: true } } } }) : [],
        resvIds.length ? tx.walletReservation.findMany({ where: { id: { in: resvIds } } }) : [],
        recovIds.length ? tx.walletRecoveryCase.findMany({ where: { id: { in: recovIds } } }) : [],
        deductionIds.length ? tx.walletDeductionRequest.findMany({ where: { id: { in: deductionIds } }, include: { receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } }) : [],
      ]);

      const [enrichedOps, reservations] = await Promise.all([
        enrichFinancialOperations(tx, partnerId, rawOps),
        enrichWalletReservations(tx, partnerId, rawReservations),
      ]);

      const itemMap = new Map<string, unknown>();
      for (const o of enrichedOps) itemMap.set(o.id, o);
      for (const t of topUps) itemMap.set(t.id, { ...t, section: "top-ups" });
      for (const p of payouts) itemMap.set(p.id, { ...p, section: "payouts" });
      for (const r of reservations) itemMap.set(r.id, r);
      for (const c of recoveries) itemMap.set(c.id, { ...c, section: "recoveries" });
      for (const d of deductions) itemMap.set(d.id, { ...d, section: "deductions" });

      const items = pageIds.map(r => itemMap.get(r.id)).filter(Boolean);
      const nextCursor = idRows.length > size ? idRows[size - 1]!.id : null;

      return json({ items, total, nextCursor });
    }

    // -------------------------------------------------------------------------
    // Single Resource Queries (top-ups, payouts, transactions, etc.)
    // -------------------------------------------------------------------------
    const tables: Record<string, string> = { "top-ups": "wallet_top_up_requests", payouts: "wallet_payout_requests", transactions: "financial_operations", profits: "financial_operations", reservations: "wallet_reservations", activity: "wallet_events", recoveries: "wallet_recovery_cases", deductions: "wallet_deduction_requests" };
    const fields: Record<string, string> = {
      "top-ups": "concat_ws(' ',t.created_at::text,t.reference,t.note,t.review::text,t.amount::text,t.id::text)",
      payouts: "concat_ws(' ',t.created_at::text,t.note,t.terms::text,t.source_amount::text,t.id::text,(SELECT a.external_reference FROM SCHEMA.wallet_payment_attempts a WHERE a.payout_request_id=t.id))",
      transactions: "concat_ws(' ',t.created_at::text,t.action,t.reason,t.details::text,t.source_id::text,t.id::text)",
      profits: "concat_ws(' ',t.created_at::text,t.action,t.reason,t.details::text,t.source_id::text,t.id::text)",
      reservations: "concat_ws(' ',t.created_at::text,t.source_type,t.source_id::text,t.amount::text,t.id::text)",
      activity: "concat_ws(' ',t.created_at::text,t.action,t.reason,t.details::text,t.source_id::text,t.id::text)",
      recoveries: "concat_ws(' ',t.created_at::text,t.reason,t.source_key,t.outstanding_usd::text,t.id::text)",
      deductions: "concat_ws(' ',t.created_at::text,t.reference,t.reason,t.decline_reason,t.amount::text,t.id::text)",
    };
    const base = { partnerCompanyId: uuid(partnerId) };
    const model = resource === "top-ups" ? tx.walletTopUpRequest : resource === "payouts" ? tx.walletPayoutRequest : (resource === "transactions" || resource === "profits") ? tx.financialOperation : resource === "reservations" ? tx.walletReservation : resource === "activity" ? tx.walletEvent : resource === "deductions" ? tx.walletDeductionRequest : tx.walletRecoveryCase;
    const filtered = status && !["transactions", "activity", "profits"].includes(resource);
    const values: unknown[] = [partnerId];
    let predicate = 't.partner_company_id=$1::uuid';
    if (resource === "profits") {
      predicate += " AND (t.action = 'COMMERCIAL_SETTLEMENT_CREDIT' OR t.reason ILIKE '%tour earnings%' OR t.reason ILIKE '%tour profit%')";
    }
    if (filtered) { values.push(status); predicate += ' AND t.status=$' + values.length; }
    if (search.trim()) {
      values.push('%' + search.trim().toLowerCase().replace(/[\\%_]/g, c => '\\' + c) + '%');
      const parameter = '$' + values.length;
      let bookingMatch = '';
      if (["transactions", "activity", "reservations", "profits"].includes(resource)) {
        const bookingLink = (resource === "transactions" || resource === "profits")
          ? 'b.id=t.source_id OR EXISTS(SELECT 1 FROM SCHEMA.financial_postings p WHERE p.operation_id=t.id AND p.booking_id=b.id)'
          : resource === "reservations"
          ? "b.id=t.source_id OR EXISTS(SELECT 1 FROM SCHEMA.booking_amendments a WHERE a.id=t.source_id AND a.booking_id=b.id)"
          : 'b.id=t.source_id';
        bookingMatch = ' OR EXISTS(SELECT 1 FROM SCHEMA.bookings b WHERE (' + bookingLink + ") AND lower(coalesce(b.official_reference,'')) LIKE " + parameter + ')';
      }
      predicate += ' AND (lower(' + fields[resource] + ') LIKE ' + parameter + bookingMatch + ')';
    }
    if (period.from && period.to) { values.push(period.from.toISOString(),period.to.toISOString()); predicate += " AND t.created_at >= $"+(values.length-1)+"::timestamptz AND t.created_at < $"+values.length+"::timestamptz"; }
    predicate = predicate.replaceAll('SCHEMA', databaseSchemaSql);
    const table = databaseSchemaSql + '."' + tables[resource] + '"';
    const count = await tx.$queryRawUnsafe<{ total: number }[]>('SELECT count(*)::int total FROM ' + table + ' t WHERE ' + predicate, ...values);
    if (cursor) {
      const anchor = await (model as typeof tx.walletEvent).findFirst({ where: { ...base, id: uuid(cursor), ...(filtered ? { status } : {}) }, select: { id: true, createdAt: true } });
      if (!anchor) return fail("INVALID_CURSOR", "This wallet page changed. Start from the latest activity.");
      values.push(anchor.createdAt, anchor.id);
      predicate += ' AND (t.created_at,t.id)<($' + (values.length-1) + '::timestamptz,$' + values.length + '::uuid)';
    }
    const ids = await tx.$queryRawUnsafe<{ id: string }[]>('SELECT t.id FROM ' + table + ' t WHERE ' + predicate + ' ORDER BY t.created_at DESC,t.id DESC LIMIT ' + (size + 1), ...values);
    const where = { ...base, id: { in: ids.slice(0,size).map(r => r.id) } };
    const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
    let rows: unknown[];
    if (resource === "top-ups") rows = await tx.walletTopUpRequest.findMany({ where, orderBy, include: { methodRevision: true, receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } });
    else if (resource === "payouts") rows = await tx.walletPayoutRequest.findMany({ where, orderBy, include: { attempt: { include: { receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } }, destinationRevision: { select: { maskedLabel: true, status: true } } } });
    else if (resource === "transactions" || resource === "profits") {
      const operations = await tx.financialOperation.findMany({ where, orderBy, include: { postings: true } });
      rows = await enrichFinancialOperations(tx, partnerId, operations);
    }
    else if (resource === "reservations") {
      const rawRes = await tx.walletReservation.findMany({ where, orderBy });
      rows = await enrichWalletReservations(tx, partnerId, rawRes);
    }
    else if (resource === "activity") rows = await tx.walletEvent.findMany({ where, orderBy });
    else if (resource === "deductions") rows = await tx.walletDeductionRequest.findMany({ where, orderBy, include: { receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } });
    else rows = await tx.walletRecoveryCase.findMany({ where, orderBy });
    const mappedRows = rows.map(r => ({ ...(r as object), section: resource === "profits" ? "transactions" : resource }));
    return json({ items: mappedRows, total: count[0]?.total ?? 0, nextCursor: ids.length > size ? ids[size-1]!.id : null });
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}

export async function listNegativeBalances() {
  if (!await walletInstalled()) {
    return {
      debtors: [],
      totalLiabilityUsd: "0.00",
      debtorCount: 0,
      oldestUnsettledTourDate: null,
    };
  }

  type DebtorRow = {
    partner_company_id: string;
    legal_name: string;
    display_name: string | null;
    contact_email: string | null;
    contact_phone: string | null;
    balance_amount: string;
    oldest_tour_date: Date | null;
  };

  const rows = await database.$queryRawUnsafe<DebtorRow[]>(`
    SELECT 
      fo.partner_company_id,
      pc.legal_name,
      pc.display_name,
      pc.contact_email,
      pc.contact_phone,
      SUM(fp.signed_amount::numeric)::text AS balance_amount,
      MIN(b.service_date) AS oldest_tour_date
    FROM ${databaseSchemaSql}.financial_postings fp
    JOIN ${databaseSchemaSql}.financial_operations fo ON fp.operation_id = fo.id
    JOIN ${databaseSchemaSql}.partner_companies pc ON fo.partner_company_id = pc.id
    LEFT JOIN ${databaseSchemaSql}.bookings b ON fp.booking_id = b.id
    WHERE fp.account = 'WALLET'
    GROUP BY fo.partner_company_id, pc.legal_name, pc.display_name, pc.contact_email, pc.contact_phone
    HAVING SUM(fp.signed_amount::numeric) < 0
    ORDER BY SUM(fp.signed_amount::numeric) ASC
  `);

  let totalLiabilityCents = 0n;
  let oldestTourDate: string | null = null;
  const now = Date.now();

  const debtors = rows.map((row) => {
    const rawAmount = signedCents(row.balance_amount);
    const liabilityUsd = money(-rawAmount);
    totalLiabilityCents += -rawAmount;

    const tourDate = row.oldest_tour_date ? new Date(row.oldest_tour_date).toISOString().slice(0, 10) : null;
    if (tourDate && (!oldestTourDate || tourDate < oldestTourDate)) {
      oldestTourDate = tourDate;
    }

    const daysOverdue = row.oldest_tour_date
      ? Math.max(0, Math.floor((now - new Date(row.oldest_tour_date).getTime()) / 86400000))
      : 0;

    return {
      partnerId: row.partner_company_id,
      legalName: row.legal_name,
      displayName: row.display_name,
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone,
      balanceUsd: money(rawAmount),
      liabilityUsd,
      daysOverdue,
      oldestTourDate: tourDate,
    };
  });

  return {
    debtors,
    totalLiabilityUsd: money(totalLiabilityCents),
    debtorCount: debtors.length,
    oldestUnsettledTourDate: oldestTourDate,
  };
}

