import { database, databaseSchemaSql } from "../../database.js";
import type { WalletTx } from "../wallet/wallet-core.js";

export type PaymentTermMode = "WEEKLY" | "EVERY_14_DAYS" | "MONTHLY" |
  "DAYS_AFTER_STATEMENT" | "DAYS_AFTER_COMPLETION";

export class PaymentTermNotFoundError extends Error {
  constructor() { super("The Partner was not found."); this.name = "PaymentTermNotFoundError"; }
}
export class PaymentTermConflictError extends Error {
  constructor(message: string) { super(message); this.name = "PaymentTermConflictError"; }
}

const DAY = 86400000;
const defaultTerm = { mode: "DAYS_AFTER_COMPLETION" as const, offsetDays: null };

type Term = Readonly<{ mode: PaymentTermMode; offsetDays: number | null; effectiveFrom: Date }>;
type Movement = Readonly<{ id: string; bookingId: string | null; currencyCode: string;
  signedAmount: string; createdAt: Date; postedAt: Date; type?: string; linkedSourceId?: string | null }>;
type StatementLink = Readonly<{ ledgerEntryId: string; issuedAt: Date }>;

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
function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function paymentDueDate(term: Readonly<{ mode: PaymentTermMode; offsetDays: number | null }>,
  postedAt: Date, statementIssuedAt: Date | null): Date | null {
  const day = utcDay(postedAt);
  if (term.mode === "DAYS_AFTER_STATEMENT") {
    return statementIssuedAt ? new Date(utcDay(statementIssuedAt).getTime() + (term.offsetDays ?? 0) * DAY) : null;
  }
  if (term.mode === "DAYS_AFTER_COMPLETION") {
    if (term.offsetDays !== null && term.offsetDays > 0) {
      return new Date(day.getTime() + term.offsetDays * DAY);
    }
    return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 5));
  }
  if (term.mode === "MONTHLY") return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 5));
  const mondayEpoch = Date.UTC(1970, 0, 5);
  if (term.mode === "EVERY_14_DAYS") {
    const elapsed = Math.floor((day.getTime() - mondayEpoch) / DAY);
    const remainder = ((elapsed % 14) + 14) % 14;
    return new Date(day.getTime() + (remainder === 0 ? 14 : 14 - remainder) * DAY);
  }
  const daysUntilMonday = (8 - day.getUTCDay()) % 7;
  return new Date(day.getTime() + (daysUntilMonday === 0 ? 7 : daysUntilMonday) * DAY);
}

export const CURRENT_PROJECTION_VERSION = 2;

export function isProjectionCacheValid(state: {
  payload: unknown;
  requiresRebuild: boolean;
  projection: unknown;
  cachedRevision: bigint | string | null;
  revision: bigint | string | null;
  asOfDay: Date | string | null;
} | null | undefined, asOfDay: Date): boolean {
  if (!state?.payload || state.requiresRebuild || !state.projection) return false;
  const proj = state.projection as { version?: number } | null;
  if (proj?.version !== CURRENT_PROJECTION_VERSION) return false;
  if (state.cachedRevision !== state.revision) return false;
  if (!state.asOfDay) return false;
  return new Date(state.asOfDay).getTime() === asOfDay.getTime();
}

export type DueProjection = {
  version?: number;
  lastCreatedAt: string | null; lastId: string | null;
  accounts: { currencyCode: string; balance: string; generalCredit: string;
    bookingCredits: Record<string, string>; buckets: { ledgerEntryId: string; bookingId: string | null;
      remaining: string; dueDate: string | null; termMode: PaymentTermMode; createdAt: string }[] }[];
};

export function advanceDueProjection(previous: DueProjection | null, movements: readonly Movement[],
  terms: readonly Term[], statements: readonly StatementLink[]): DueProjection {
  type Bucket = { ledgerEntryId: string; bookingId: string | null; remaining: bigint;
    dueDate: Date | null; termMode: PaymentTermMode; createdAt: Date };
  const byCurrency = new Map<string, { balance: bigint; buckets: Bucket[]; generalCredit: bigint;
    bookingCredits: Map<string, bigint>; bookingBuckets: Map<string, Bucket[]>;
    bookingPositions: Map<string, number>; generalPosition: number }>();
  for (const account of previous?.accounts ?? []) {
    const buckets = account.buckets.map((bucket) => ({ ...bucket, remaining: minor(bucket.remaining),
      dueDate: bucket.dueDate ? new Date(bucket.dueDate) : null, createdAt: new Date(bucket.createdAt) }));
    const bookingBuckets = new Map<string, Bucket[]>();
    for (const bucket of buckets) if (bucket.bookingId) {
      const list = bookingBuckets.get(bucket.bookingId) ?? [];
      list.push(bucket); bookingBuckets.set(bucket.bookingId, list);
    }
    byCurrency.set(account.currencyCode, { balance: minor(account.balance), generalCredit: minor(account.generalCredit),
      bookingCredits: new Map(Object.entries(account.bookingCredits).map(([id, value]) => [id, minor(value)])),
      buckets, bookingBuckets, bookingPositions: new Map(), generalPosition: 0 });
  }
  const issued = new Map(statements.map((item) => [item.ledgerEntryId, item.issuedAt]));
  const sortedTerms = [...terms].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
  const sorted = [...movements].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() ||
    a.id.localeCompare(b.id));
  const termAt = (at: Date) => {
    let low = 0, high = sortedTerms.length;
    while (low < high) { const middle = (low + high) >>> 1;
      if (sortedTerms[middle]!.effectiveFrom <= at) low = middle + 1; else high = middle; }
    return sortedTerms[low - 1] ?? defaultTerm;
  };
  for (const entry of sorted) {
    const currencyCode = entry.currencyCode.trim();
    let account = byCurrency.get(currencyCode);
    if (!account) {
      account = { balance: 0n, buckets: [], generalCredit: 0n, bookingCredits: new Map(),
        bookingBuckets: new Map(), bookingPositions: new Map(), generalPosition: 0 };
      byCurrency.set(currencyCode, account);
    }
    const signed = minor(entry.signedAmount);
    account.balance += signed;
    if (signed > 0n) {
      // Approved policy: select terms when recorded; calculate the due day from postedAt.
      const term = termAt(entry.createdAt);
      const bucket: Bucket = { ledgerEntryId: entry.id, bookingId: entry.bookingId,
        remaining: signed, dueDate: paymentDueDate(term, entry.postedAt, issued.get(entry.id) ?? null),
        termMode: term.mode, createdAt: entry.createdAt };
      const ownCredit = entry.bookingId ? account.bookingCredits.get(entry.bookingId) ?? 0n : 0n;
      const ownApplied = ownCredit < bucket.remaining ? ownCredit : bucket.remaining;
      bucket.remaining -= ownApplied;
      if (entry.bookingId) account.bookingCredits.set(entry.bookingId, ownCredit - ownApplied);
      const generalApplied = account.generalCredit < bucket.remaining ? account.generalCredit : bucket.remaining;
      bucket.remaining -= generalApplied;
      account.generalCredit -= generalApplied;
      account.buckets.push(bucket);
      if (entry.bookingId) {
        const list = account.bookingBuckets.get(entry.bookingId) ?? [];
        list.push(bucket); account.bookingBuckets.set(entry.bookingId, list);
      }
    } else if (signed < 0n) {
      let credit = -signed;
      if (entry.type === "MONTHLY_WALLET_TRANSFER") {
        if (entry.linkedSourceId) {
          const targetBucket = account.buckets.find((b) => b.ledgerEntryId === entry.linkedSourceId);
          if (targetBucket && targetBucket.remaining > 0n) {
            const applied = credit < targetBucket.remaining ? credit : targetBucket.remaining;
            targetBucket.remaining -= applied;
            credit -= applied;
          }
        }
        // Do not fall through to general FIFO for monthly wallet transfers
      } else if (credit > 0n) {
        const eligible = entry.bookingId ? account.bookingBuckets.get(entry.bookingId) ?? [] : account.buckets;
        let position = entry.bookingId ? account.bookingPositions.get(entry.bookingId) ?? 0 : account.generalPosition;
        while (position < eligible.length && credit > 0n) {
          const bucket = eligible[position]!;
          const applied = credit < bucket.remaining ? credit : bucket.remaining;
          bucket.remaining -= applied; credit -= applied;
          if (bucket.remaining === 0n) position++;
        }
        if (entry.bookingId) account.bookingPositions.set(entry.bookingId, position);
        else account.generalPosition = position;
        if (entry.bookingId) account.bookingCredits.set(entry.bookingId,
          (account.bookingCredits.get(entry.bookingId) ?? 0n) + credit);
        else account.generalCredit += credit;
      }
    }
  }
  const last = sorted.at(-1);
  return { version: CURRENT_PROJECTION_VERSION,
    lastCreatedAt: last?.createdAt.toISOString() ?? previous?.lastCreatedAt ?? null,
    lastId: last?.id ?? previous?.lastId ?? null,
    accounts: [...byCurrency.entries()].map(([currencyCode, account]) => ({ currencyCode,
      balance: money(account.balance), generalCredit: money(account.generalCredit),
      bookingCredits: Object.fromEntries([...account.bookingCredits].filter(([, value]) => value !== 0n)
        .map(([id, value]) => [id, money(value)])),
      buckets: account.buckets.filter((bucket) => bucket.remaining > 0n).map((bucket) => ({ ...bucket,
        remaining: money(bucket.remaining), dueDate: bucket.dueDate?.toISOString() ?? null,
        createdAt: bucket.createdAt.toISOString() })),
    })) };
}

export function projectionDues(projection: DueProjection, now: Date) {
  const today = utcDay(now).getTime();
  return [...projection.accounts].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode)).map((account) => {
    const buckets = account.buckets.map((bucket) => ({ ...bucket, remaining: minor(bucket.remaining),
      dueDate: bucket.dueDate ? new Date(bucket.dueDate) : null }));
    let remainingCredit = minor(account.generalCredit) + Object.values(account.bookingCredits).reduce((a, b) => a + minor(b), 0n);
    for (const bucket of buckets) {
      const applied = remainingCredit < bucket.remaining ? remainingCredit : bucket.remaining;
      bucket.remaining -= applied; remainingCredit -= applied;
      if (remainingCredit === 0n) break;
    }
    const rows = buckets.filter((item) => item.remaining > 0n).map((item) => {
      const day = item.dueDate?.getTime() ?? null;
      const daysOverdue = day !== null && day < today ? Math.round((today - day) / DAY) : 0;
      const status = day === null ? "UNBILLED" : day < today ? "OVERDUE" : day === today ?
        "DUE_TODAY" : day <= today + 7 * DAY ? "DUE_SOON" : "UPCOMING";
      return { ledgerEntryId: item.ledgerEntryId, bookingId: item.bookingId,
        remainingAmount: money(item.remaining), dueDate: item.dueDate?.toISOString().slice(0, 10) ?? null,
        termMode: item.termMode, status, daysOverdue };
    });
    const sum = (predicate: (row: (typeof rows)[number]) => boolean) =>
      money(rows.filter(predicate).reduce((total, row) => total + minor(row.remainingAmount), 0n));
    return { currencyCode: account.currencyCode, signedBalance: account.balance,
      amountDue: sum((row) => row.status === "OVERDUE" || row.status === "DUE_TODAY"),
      overdueAmount: sum((row) => row.status === "OVERDUE"),
      dueSoonAmount: sum((row) => row.status === "DUE_SOON"),
      unbilledAmount: sum((row) => row.status === "UNBILLED"),
      oldestDueDate: rows.flatMap((row) => row.dueDate ? [row.dueDate] : []).sort()[0] ?? null,
      items: rows };
  });
}

export function calculateDues(movements: readonly Movement[], terms: readonly Term[],
  statements: readonly StatementLink[], now: Date) {
  return projectionDues(advanceDueProjection(null, movements, terms, statements), now);
}

async function enrichDuesWithBookingInfo(rawDues: ReturnType<typeof projectionDues>) {
  const allLedgerIds = Array.from(new Set(rawDues.flatMap((d) => d.items.map((i) => i.ledgerEntryId))));
  const ledgerEntries = allLedgerIds.length > 0
    ? await database.ledgerEntry.findMany({
        where: { id: { in: allLedgerIds } },
        select: { id: true, bookingId: true, memo: true },
      })
    : [];
  const ledgerMap = new Map(ledgerEntries.map((l) => [l.id, l]));

  const allBookingIds = new Set<string>();
  const memoRefMatches = new Set<string>();

  for (const d of rawDues) {
    for (const item of d.items) {
      const l = ledgerMap.get(item.ledgerEntryId);
      const bId = item.bookingId || l?.bookingId;
      if (bId) allBookingIds.add(bId);
      if (l?.memo) {
        const match = l.memo.match(/FP-\d{4}-\d+/i) || l.memo.match(/FP-[A-Z0-9-]+/i);
        if (match) memoRefMatches.add(match[0]);
      }
    }
  }

  const bookings = (allBookingIds.size > 0 || memoRefMatches.size > 0)
    ? await database.booking.findMany({
        where: {
          OR: [
            ...(allBookingIds.size > 0 ? [{ id: { in: Array.from(allBookingIds) } }] : []),
            ...(memoRefMatches.size > 0 ? [{ officialReference: { in: Array.from(memoRefMatches) } }] : []),
          ],
        },
        select: {
          id: true,
          officialReference: true,
          serviceDate: true,
          departureLocalTime: true,
          serviceStartsAt: true,
          adultCount: true,
          childCount: true,
          infantCount: true,
          product: { select: { name: true } },
        },
      })
    : [];

  const bookingById = new Map(bookings.map((b) => [b.id, b]));
  const bookingByRef = new Map(bookings.flatMap((b) => b.officialReference ? [[b.officialReference.toUpperCase(), b]] : []));

  return rawDues.map((due) => ({
    ...due,
    items: due.items.map((item) => {
      const l = ledgerMap.get(item.ledgerEntryId);
      const bId = item.bookingId || l?.bookingId;
      const refMatch = l?.memo ? (l.memo.match(/FP-\d{4}-\d+/i) || l.memo.match(/FP-[A-Z0-9-]+/i))?.[0]?.toUpperCase() : null;
      const b = (bId ? bookingById.get(bId) : null) || (refMatch ? bookingByRef.get(refMatch) : null);

      if (!b) {
        return {
          ...item,
          productName: l?.memo ?? null,
        };
      }
      const adult = b.adultCount ?? 0;
      const child = b.childCount ?? 0;
      const infant = b.infantCount ?? 0;
      const pax = (adult > 0 || child > 0 || infant > 0)
        ? `${adult} Ad · ${child} Ch · ${infant} Inf`
        : null;
      const time = b.departureLocalTime || (b.serviceStartsAt ? b.serviceStartsAt.toISOString().slice(11, 16) : null);
      return {
        ...item,
        bookingId: b.id,
        bookingReference: b.officialReference,
        productName: b.product?.name ?? null,
        paxSummary: pax,
        serviceDate: b.serviceDate ? b.serviceDate.toISOString().slice(0, 10) : null,
        timeSlot: time,
      };
    }),
  }));
}

/** Reuses the durable ledger checkpoint; callers provide the transaction. */
export async function getDueProjection(tx: WalletTx, partnerCompanyId: string, now = new Date()) {
  const asOfDay = utcDay(now);
  await tx.$executeRawUnsafe(`INSERT INTO ${databaseSchemaSql}.partner_due_states (partner_company_id) VALUES ($1::uuid) ON CONFLICT (partner_company_id) DO NOTHING`, partnerCompanyId);
  await tx.$queryRawUnsafe(`SELECT partner_company_id FROM ${databaseSchemaSql}.partner_due_states WHERE partner_company_id=$1::uuid FOR UPDATE`, partnerCompanyId);
  const state = await tx.partnerDueState.findUniqueOrThrow({where:{partnerCompanyId}});
  if (isProjectionCacheValid(state, asOfDay)) {
    return { projection: state.projection as DueProjection, dues: state.payload as ReturnType<typeof calculateDues> };
  }
  const currentProj = state.projection as (DueProjection & { version?: number }) | null;
  const isCurrentVersion = currentProj?.version === CURRENT_PROJECTION_VERSION;
  let projection = isCurrentVersion ? currentProj : null;
  let rebuild = state.requiresRebuild || !projection;
  if (!rebuild && projection?.lastCreatedAt && projection.lastId) {
    rebuild = await tx.partnerDuePendingEntry.findFirst({ where: { partnerCompanyId, ledgerEntry: {
      OR: [{ createdAt: { lt: new Date(projection.lastCreatedAt) } },
        { createdAt: new Date(projection.lastCreatedAt), id: { lte: projection.lastId } }] } },
      select: { ledgerEntryId: true } }) !== null;
  }
  if (rebuild || state.cachedRevision !== state.revision) {
    const terms = await tx.partnerPaymentTermVersion.findMany({ where: { partnerCompanyId },
      select: { mode: true, offsetDays: true, effectiveFrom: true },
      orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });
    if (rebuild) projection = null;
    let after: { createdAt: Date; id: string } | null = null;
    while (true) {
      const boundary: { createdAt: Date; id: string } | null = after;
      const condition = boundary ? { OR: [{ createdAt: { gt: boundary.createdAt } },
        { createdAt: boundary.createdAt, id: { gt: boundary.id } }] } : {};
      const select = { id: true, bookingId: true, currencyCode: true, signedAmount: true, createdAt: true, postedAt: true, type: true } as const;
      const entries: (Omit<Movement, "signedAmount"> & { signedAmount: { toFixed: (digits: number) => string } })[] = rebuild ?
        await tx.ledgerEntry.findMany({ where: { partnerCompanyId, ...condition }, select,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 2000 }) :
        (await tx.partnerDuePendingEntry.findMany({ where: { partnerCompanyId, ledgerEntry: condition },
          select: { ledgerEntry: { select } }, orderBy: [
            { ledgerEntry: { createdAt: "asc" } }, { ledgerEntryId: "asc" }], take: 2000 }))
          .map((pending) => pending.ledgerEntry);
      if (!entries.length) break;
      const transferIds = entries.filter((e) => e.type === "MONTHLY_WALLET_TRANSFER").map((e) => e.id);
      const monthlySources = transferIds.length > 0
        ? await tx.monthlyFinanceSource.findMany({
            where: { transferEntryId: { in: transferIds } },
            select: { transferEntryId: true, ledgerEntryId: true },
          })
        : [];
      const linkMap = new Map(monthlySources.map((s) => [s.transferEntryId, s.ledgerEntryId]));
      const lines = await tx.partnerStatementLine.findMany({ where: {
        ledgerEntryId: { in: entries.map((entry) => entry.id) }, statement: {
          partnerCompanyId, issuedAt: { not: null }, status: { not: "VOIDED" } } },
        select: { ledgerEntryId: true, statement: { select: { issuedAt: true } } } });
      projection = advanceDueProjection(projection, entries.map((entry) => ({ ...entry,
        signedAmount: entry.signedAmount.toFixed(2),
        linkedSourceId: linkMap.get(entry.id) ?? null })), terms, lines.flatMap((line) =>
          line.statement.issuedAt ? [{ ledgerEntryId: line.ledgerEntryId, issuedAt: line.statement.issuedAt }] : []));
      const last = entries.at(-1)!;
      after = { createdAt: last.createdAt, id: last.id };
      if (entries.length < 2000) break;
    }
  }
  const finalProjection: DueProjection = {
    ...(projection ?? { accounts: [], lastCreatedAt: null, lastId: null }),
    version: CURRENT_PROJECTION_VERSION,
  };
  const dues = projectionDues(finalProjection, now);
  await tx.partnerDuePendingEntry.deleteMany({ where: { partnerCompanyId } });
  await tx.partnerDueState.update({ where: { partnerCompanyId }, data: {
    cachedRevision: state.revision, asOfDay, payload: dues, projection: finalProjection, requiresRebuild: false,
  } });
  return { projection: finalProjection, dues };
}

export class PartnerPaymentTermsService {
  async current(partnerCompanyId: string, cursor: string | null = null) {
    const partner = await database.partnerCompany.findUnique({ where: { id: partnerCompanyId }, select: { id: true } });
    if (!partner) throw new PaymentTermNotFoundError();
    const versions = await database.partnerPaymentTermVersion.findMany({ where: { partnerCompanyId },
      orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }], take: 21,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    const current = cursor ? await database.partnerPaymentTermVersion.findFirst({ where: { partnerCompanyId },
      orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }] }) : versions[0];
    const history = versions.slice(0, 20);
    return { current: current ?? { ...defaultTerm, effectiveFrom: null }, history,
      nextCursor: versions.length > 20 ? history.at(-1)?.id ?? null : null,
      historyTotal: await database.partnerPaymentTermVersion.count({ where: { partnerCompanyId } }) };
  }

  async set(partnerCompanyId: string, mode: PaymentTermMode, offsetDays: number | null,
    actorId: string, reason: string) {
    if (reason.trim().length < 10 || reason.length > 500 ||
      ["DAYS_AFTER_STATEMENT", "DAYS_AFTER_COMPLETION"].includes(mode) &&
        (!Number.isInteger(offsetDays) || offsetDays! < 1 || offsetDays! > 365) ||
      !["DAYS_AFTER_STATEMENT", "DAYS_AFTER_COMPLETION"].includes(mode) && offsetDays !== null) {
      throw new PaymentTermConflictError("Provide valid terms and a reason of 10 to 500 characters.");
    }
    return database.$transaction(async (tx) => {
      const locked = await tx.partnerCompany.updateMany({ where: { id: partnerCompanyId,
        status: { not: "ARCHIVED" } }, data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new PaymentTermNotFoundError();
      const latest = await tx.partnerPaymentTermVersion.findFirst({ where: { partnerCompanyId },
        orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }] });
      if (latest?.mode === mode && latest.offsetDays === offsetDays) return latest;
      return tx.partnerPaymentTermVersion.create({ data: { partnerCompanyId, mode,
        offsetDays, reason: reason.trim(), createdByUserId: actorId } });
    });
  }

  async dues(partnerCompanyId: string, now = new Date()) {
    const partner = await database.partnerCompany.findUnique({ where: { id: partnerCompanyId }, select: { id: true } });
    if (!partner) throw new PaymentTermNotFoundError();
    const asOfDay = utcDay(now);
    const cached = await database.partnerDueState.findUnique({ where: { partnerCompanyId } });
    if (cached && isProjectionCacheValid(cached, asOfDay)) {
      return await enrichDuesWithBookingInfo(cached.payload as ReturnType<typeof calculateDues>);
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await database.$transaction(tx => getDueProjection(tx, partnerCompanyId, now), { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 120000 });
        return await enrichDuesWithBookingInfo(result.dues);
      } catch (error) {
        if (attempt === 2 || typeof error !== "object" || error === null ||
          !("code" in error) || error.code !== "P2034") throw error;
      }
    }
    throw new Error("Could not calculate partner dues after concurrent updates.");
  }
}
