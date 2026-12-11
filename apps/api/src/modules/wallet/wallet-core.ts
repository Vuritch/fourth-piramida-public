import { recordMonthlyRepayment } from "../finance/monthly-repayments.js";
import { permittedRecipients } from "../access/notification-access.js";
import { randomUUID, createHash } from "node:crypto";
import { database, databaseSchemaSql } from "../../database.js";
import { financialRequestHash } from "../finance/financial-request.js";
import { dispatchWalletNotification } from "./wallet-notifications.js";

export type WalletTx = Omit<typeof database, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
export class WalletError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 409) { super(message); this.name = "WalletError"; }
}
export function fail(code: string, message: string, status = 409): never { throw new WalletError(code, message, status); }
export const json = <T>(value: T) => JSON.parse(JSON.stringify(value));
export function cents(value: unknown, allowZero = false): bigint {
  const s = String(value);
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(s)) return fail("INVALID_AMOUNT", "Enter an amount with up to two decimal places.", 422);
  const [w = "0", f = ""] = s.split("."); const n = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  if (!allowZero && n === 0n) return fail("INVALID_AMOUNT", "The amount must be greater than zero.", 422);
  return n;
}
export function signedCents(value: unknown): bigint { const s = String(value); return s.startsWith("-") ? -cents(s.slice(1), true) : cents(s, true); }
export function money(value: bigint): string { const n = value < 0n ? -value : value; if (n > 99999999999999n) fail("AMOUNT_OUT_OF_RANGE", "The financial amount exceeds the supported limit.", 422); return `${value < 0n ? "-" : ""}${n / 100n}.${String(n % 100n).padStart(2, "0")}`; }
export const min = (a: bigint, b: bigint) => a < b ? a : b;
export const max = (a: bigint, b: bigint) => a > b ? a : b;
export function rate(value: unknown): bigint {
  const s = String(value); if (!/^\d{1,10}(?:\.\d{1,8})?$/.test(s)) return fail("INVALID_RATE", "Enter a positive exchange rate with up to eight decimals.", 422);
  const [w = "0", f = ""] = s.split("."); const n = BigInt(w) * 100000000n + BigInt(f.padEnd(8, "0"));
  if (n <= 0n) return fail("INVALID_RATE", "The exchange rate must be positive.", 422); return n;
}
export const round = (n: bigint, d: bigint) => {
  if (d <= 0n) throw new Error("Denominator must be positive");
  const abs = n < 0n ? -n : n;
  const rounded = (abs + d / 2n) / d;
  return n < 0n ? -rounded : rounded;
};
export const toUsd = (n: bigint, units: string) => round(n * 100000000n, rate(units));
export const convert = (n: bigint, from: string, to: string) => round(n * rate(to), rate(from));
export const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const uuid = (v: unknown): string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v) ? v : fail("INVALID_ID", "A valid request identifier is required.", 422);
export const reason = (v: unknown): string => typeof v === "string" && v.trim().length >= 5 && v.trim().length <= 1000 ? v.trim() : fail("REASON_REQUIRED", "Explain the reason using 5 to 1,000 characters.", 422);
export function version(actual: number, expected: number) { if (actual !== expected) fail("VERSION_CONFLICT", "This item changed. Reload it before continuing."); }

let installation: { at: number; installed: boolean } | undefined;
export async function walletInstalled(tx: Pick<WalletTx, "$queryRawUnsafe"> = database) {
  if (installation && Date.now() - installation.at < (installation.installed ? 60000 : 3000)) return installation.installed;
  const rows = await tx.$queryRawUnsafe<{ installed: boolean }[]>("SELECT to_regclass($1) IS NOT NULL AS installed", `${databaseSchemaSql}.partner_wallets`);
  const installed = rows[0]?.installed === true; installation = { at: Date.now(), installed }; return installed;
}
export async function requireWallet(tx: WalletTx = database) { if (!await walletInstalled(tx)) fail("WALLET_SETUP_REQUIRED", "Wallet setup is awaiting the approved database migration.", 503); }
/** All financial writers acquire this lock before a booking or Partner row lock. */
export async function lockPartnerFinance(tx: Pick<WalletTx, "$queryRawUnsafe">, partnerId: string) {
  await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock_shared(hashtext($1),0)::text", `${databaseSchemaSql}:finance-gate`);
  const validatedId = uuid(partnerId);
  await tx.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))::text /* partner-finance:${databaseSchemaSql}:${validatedId} */`, `${databaseSchemaSql.replaceAll('"', '')}:partner-finance`, validatedId);
}
export async function lockAllPartnerFinance(tx: Pick<WalletTx, "$queryRawUnsafe">) {
  await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1),0)::text", `${databaseSchemaSql}:finance-gate`);
}
export async function walletTransaction<T>(partnerId: string, work: (tx: WalletTx) => Promise<T>, options: { allPartners?: boolean; timeoutMs?: number } = {}): Promise<T> {
  const { allPartners = false, timeoutMs = 25_000 } = options;
  for (let attempt = 0; ; attempt++) {
    try { return await database.$transaction(async tx => {
      await requireWallet(tx);
      const isGlobal = allPartners || partnerId === "global" || partnerId === "self" || partnerId === "00000000-0000-0000-0000-000000000000";
      if (isGlobal) {
        await lockAllPartnerFinance(tx);
        return work(tx);
      }
      await lockPartnerFinance(tx, partnerId);
      const partner = await tx.partnerCompany.findUnique({ where: { id: partnerId }, select: { status: true } });
      if (!partner) return fail("NOT_FOUND", "Partner not found.", 404);
      await tx.partnerWallet.upsert({ where: { partnerCompanyId: partnerId }, create: { partnerCompanyId: partnerId }, update: {} });
      return work(tx);
    }, { isolationLevel: "Serializable", timeout: timeoutMs }); }
    catch (e) { if (attempt < 3 && retryableFinancialConflict(e)) continue; throw e; }
  }
}
export function retryableFinancialConflict(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as Record<string, unknown>;
  if (["P2034", "40001", "40P01"].includes(String(value["code"] ?? value["originalCode"]))) return true;
  return ["meta", "cause", "driverAdapterError"].some(key => retryableFinancialConflict(value[key], depth + 1));
}
export async function assertOutgoing(tx: WalletTx, partnerId: string) {
  const [wallet, partner, recovery] = await Promise.all([
    tx.partnerWallet.findUnique({ where: { partnerCompanyId: partnerId } }),
    tx.partnerCompany.findUnique({ where: { id: partnerId }, select: { status: true } }),
    tx.walletRecoveryCase.findFirst({ where: { partnerCompanyId: partnerId, status: "OPEN" }, select: { id: true } }),
  ]);
  if (wallet?.status !== "ACTIVE" || partner?.status !== "ACTIVE" || recovery) fail("FUNDS_RESTRICTED", "Outgoing funds are restricted. Contact Admin to resolve the account review.");
}
export async function balance(tx: WalletTx, partnerId: string) {
  const [cash, held] = await Promise.all([
    tx.financialPosting.aggregate({ where: { account: "WALLET", operation: { partnerCompanyId: partnerId } }, _sum: { signedAmount: true } }),
    tx.walletReservation.aggregate({ where: { partnerCompanyId: partnerId, status: "ACTIVE" }, _sum: { amount: true } }),
  ]);
  const total = signedCents(cash._sum.signedAmount ?? "0"), reserved = cents(held._sum.amount ?? "0", true);
  return { total, reserved, available: total - reserved };
}
export async function event(tx: WalletTx, partnerId: string | null, sourceType: string, sourceId: string, action: string, actorId: string | null, note: string, details: unknown = {}) {
  const item = await tx.walletEvent.create({ data: { partnerCompanyId: partnerId, sourceType, sourceId, action, actorId, reason: note, details: json(details) } });
  await tx.administrativeAuditEvent.create({ data: { actorId, partnerCompanyId: partnerId, category: "FINANCE", entityType: sourceType, entityId: sourceId, action, detail: JSON.stringify({ eventId: item.id, reason: note, ...json(details) }) } });
  return item;
}
export async function notify(tx: WalletTx, partnerId: string, sourceId: string, title: string, body: string, toAdmin = false, priority: "NORMAL" | "HIGH" = "NORMAL", customPath?: string) {
  const requiredPermission = "wallet.view";
  const users = await permittedRecipients(tx, await tx.user.findMany({
    where: toAdmin
      ? { role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } }
      : { partnerCompanyId: partnerId, role: { in: ["PARTNER_ADMIN", "PARTNER_STAFF"] } },
    select: { id: true, partnerCompanyId: true },
  }), requiredPermission);
  if (!users.length) return { notificationsCreated: 0, emailsQueued: 0 };

  const notice = await tx.walletEvent.create({
    data: { partnerCompanyId: partnerId, sourceType: "WALLET", sourceId, action: "NOTICE_QUEUED", reason: title, details: { title, body } },
  });

  const deepLink = customPath ?? (toAdmin
    ? `/wallets?partnerId=${partnerId}&itemId=${sourceId}`
    : `/partner/wallet?itemId=${sourceId}`);
  return dispatchWalletNotification(tx, users, {
    sourceEntityType: "WALLET_EVENT", sourceEntityId: notice.id, title, body, deepLink, requiredPermission, priority,
  });
}
type Posting = { account: string; currency: string; amount: bigint; bookingId?: string | null };
export async function operation(tx: WalletTx, input: { partnerId: string; action: string; requestId: string; fields: readonly unknown[]; businessKey?: string; actorId: string | null; sourceType: string; sourceId: string; reason: string; details?: unknown; reversalOfId?: string; reservedChange?: bigint }, postings: Posting[]) {
  const hash = financialRequestHash(input.requestId, input.fields);
  const old = await tx.financialOperation.findUnique({ where: { partnerCompanyId_action_requestId: { partnerCompanyId: input.partnerId, action: input.action, requestId: input.requestId } } });
  if (old) { if (old.requestHash !== hash) fail("REQUEST_REUSED", "This request identifier belongs to a different operation."); return old; }
  const grouped = new Map<string, Posting>();
  for (const p of postings) { const key = `${p.account}:${p.currency}:${p.bookingId ?? ""}`; const prior = grouped.get(key); grouped.set(key, { ...p, amount: p.amount + (prior?.amount ?? 0n) }); }
  const lines = [...grouped.values()].filter(p => p.amount !== 0n);
  if (lines.length < 2 || [...new Set(lines.map(p => p.currency))].some(c => lines.filter(p => p.currency === c).reduce((n, p) => n + p.amount, 0n) !== 0n)) fail("UNBALANCED_OPERATION", "The financial operation does not balance.");
  const beforeBal = await balance(tx, input.partnerId);
  const walletLines = lines.filter(p => p.account === "WALLET");
  const impactTotal = walletLines.reduce((acc, p) => acc + p.amount, 0n);

  let impactReserved = input.reservedChange ?? 0n;
  if (input.action === "BOOKING_CAPTURE") {
    impactReserved = impactTotal;
  }
  if (impactReserved > 0n || beforeBal.reserved + impactReserved < 0n) fail("INVALID_RESERVATION_IMPACT", "The financial operation must match its consumed reservation.");
  const impactAvailable = impactTotal - impactReserved;

  const afterBal = {
    total: beforeBal.total + impactTotal,
    reserved: beforeBal.reserved + impactReserved,
    available: beforeBal.available + impactAvailable,
  };

  const balanceSnapshot = {
    before: {
      available: money(beforeBal.available),
      reserved: money(beforeBal.reserved),
      total: money(beforeBal.total),
    },
    impact: {
      available: money(impactAvailable),
      reserved: money(impactReserved),
      total: money(impactTotal),
    },
    after: {
      available: money(afterBal.available),
      reserved: money(afterBal.reserved),
      total: money(afterBal.total),
    },
  };

  const currentDetails = (input.details && typeof input.details === "object" ? (input.details as Record<string, unknown>) : {}) as Record<string, unknown>;
  const mergedDetails = {
    ...currentDetails,
    balanceSnapshotVersion: 2,
    balanceSnapshot: currentDetails["balanceSnapshot"] ?? balanceSnapshot,
  };

  const op = await tx.financialOperation.create({ data: { partnerCompanyId: input.partnerId, action: input.action, requestId: input.requestId, requestHash: hash, businessKey: input.businessKey ?? `${input.action}:${input.partnerId}:${input.requestId}`, actorId: input.actorId, sourceType: input.sourceType, sourceId: input.sourceId, reason: input.reason, details: json(mergedDetails), reversalOfId: input.reversalOfId ?? null } });
  await tx.financialPosting.createMany({ data: lines.map(p => ({ operationId: op.id, account: p.account, currencyCode: p.currency, signedAmount: money(p.amount), bookingId: p.bookingId ?? null })) });
  if (impactTotal !== 0n || input.reversalOfId) await recordMonthlyRepayment(tx, input.partnerId, op.id, input.reversalOfId, beforeBal.total, afterBal.total);
  await event(tx, input.partnerId, input.sourceType, input.sourceId, input.action, input.actorId, input.reason, { operationId: op.id, ...json(mergedDetails) });
  return op;
}
export async function existingOperation(tx: WalletTx, partnerId: string, action: string, requestId: string, fields: readonly unknown[]) {
  const hash = financialRequestHash(requestId, fields);
  const op = await tx.financialOperation.findUnique({ where: { partnerCompanyId_action_requestId: { partnerCompanyId: partnerId, action, requestId } } });
  if (op && op.requestHash !== hash) fail("REQUEST_REUSED", "This request identifier belongs to a different operation."); return op;
}
export async function reserve(tx: WalletTx, partnerId: string, sourceType: "BOOKING" | "AMENDMENT" | "PAYOUT", sourceId: string, amount: bigint, actorId: string | null, note: string) {
  const old = await tx.walletReservation.findFirst({ where: { sourceType, sourceId, status: "ACTIVE", partnerCompanyId: partnerId } });
  const before = old ? cents(old.amount) : 0n;
  if (amount > before) { await assertOutgoing(tx, partnerId); if ((await balance(tx, partnerId)).available < amount - before) fail("INSUFFICIENT_WALLET", "Your available wallet balance is too low. Top up or choose another permitted payment source."); }
  if (before === amount) return old;
  const row = old ? await tx.walletReservation.update({ where: { id: old.id }, data: { amount: amount > 0n ? money(amount) : old.amount, status: amount > 0n ? "ACTIVE" : "RELEASED", version: { increment: 1 } } }) : amount > 0n ? await tx.walletReservation.create({ data: { partnerCompanyId: partnerId, sourceType, sourceId, amount: money(amount) } }) : null;
  if (row) { await tx.walletReservationEvent.create({ data: { reservationId: row.id, action: amount === 0n ? "RELEASE" : old ? "ADJUST" : "RESERVE", beforeAmount: money(before), afterAmount: money(amount), actorId, reason: note } }); await event(tx, partnerId, "WALLET_RESERVATION", row.id, amount === 0n ? "HOLD_RELEASED" : "HOLD_RESERVED", actorId, note, { sourceType, sourceId, amount: money(amount) }); }
  return row;
}
export async function capture(tx: WalletTx, partnerId: string, sourceType: "BOOKING" | "AMENDMENT", sourceId: string, bookingId: string, actorId: string) {
  const hold = await tx.walletReservation.findFirst({ where: { partnerCompanyId: partnerId, sourceType, sourceId, status: "ACTIVE" } });
  if (!hold) return 0n;
  const n = cents(hold.amount);
  await operation(tx, { partnerId, action: "BOOKING_CAPTURE", requestId: hold.id, fields: [hold.id, money(n)], actorId, sourceType, sourceId, reason: "Confirmed booking funding" }, [{ account: "WALLET", currency: "USD", amount: -n }, { account: "BOOKING_FUNDING", currency: "USD", amount: n, bookingId }]);
  await tx.walletReservation.update({ where: { id: hold.id }, data: { status: "CAPTURED", version: { increment: 1 } } });
  await tx.walletReservationEvent.create({ data: { reservationId: hold.id, action: "CAPTURE", beforeAmount: hold.amount, afterAmount: "0.00", actorId, reason: "Confirmed booking funding" } });
  await tx.bookingWalletFunding.update({ where: { bookingId }, data: { capturedUsd: { increment: money(n) }, version: { increment: 1 } } }); return n;
}
export async function fx(tx: WalletTx, currency: string) {
  if (currency === "USD") return { currency, unitsPerUsd: "1.00000000", versionId: null as string | null };
  const now = new Date();
  const cutoff = new Date(now.getTime() - 24 * 3600000);
  const live = await tx.liveFxObservation.findFirst({
    where: { baseCurrencyCode: "USD", quoteCurrencyCode: currency, rateTimestamp: { lte: now, gte: cutoff } },
    orderBy: { rateTimestamp: "desc" },
  });
  const item = await tx.commercialFxRate.findFirst({
    where: { currencyCode: currency, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
    orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
  });
  if (live && (!item || live.rateTimestamp >= item.effectiveFrom)) {
    return { currency, unitsPerUsd: live.unitsPerBase.toFixed(8), versionId: live.id };
  }
  if (item) {
    return { currency, unitsPerUsd: item.unitsPerUsd.toFixed(8), versionId: item.id };
  }
  if (live) {
    return { currency, unitsPerUsd: live.unitsPerBase.toFixed(8), versionId: live.id };
  }
  return fail("FX_UNAVAILABLE", "The commercial exchange rate is unavailable. Contact Admin.");
}
export async function quote(tx: WalletTx, partnerId: string, action: string, payload: unknown) { return tx.walletQuote.create({ data: { partnerCompanyId: partnerId, action, payload: json(payload), expiresAt: new Date(Date.now() + 300000) } }); }
export async function readQuote<T>(tx: WalletTx, partnerId: string, id: string, action: string): Promise<T> {
  const q = await tx.walletQuote.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId, action } });
  if (!q || q.expiresAt.getTime() <= Date.now()) return fail("QUOTE_EXPIRED", "This preview expired. Review a fresh calculation before confirming."); return q.payload as T;
}
export const newId = randomUUID;
