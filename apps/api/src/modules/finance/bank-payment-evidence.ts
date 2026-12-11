import { createHash } from "node:crypto";
import { z } from "zod";
import { database, databaseSchemaSql } from "../../database.js";

type Tx = Omit<typeof database, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
export class PaymentEvidenceConflictError extends Error {}
const key = (s: string) => s.toLowerCase().replace(/\s/g, "");
const minor = (s: string) => { if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) throw new PaymentEvidenceConflictError("Use a positive bank receipt amount with at most two decimals."); const [w="0",f=""] = s.split("."); return BigInt(w)*100n+BigInt(f.padEnd(2,"0")); };
const money = (n: bigint) => `${n/100n}.${String(n%100n).padStart(2,"0")}`;

export type DuplicatePaymentMatch = {
  id: string;
  partnerCompanyId: string;
  status: string;
  reference?: string | null;
  amount?: string | null;
  currencyCode?: string | null;
  createdAt?: Date | string | null;
  partnerName?: string | null;
};

/** Include historic paths: a new evidence register must not overlook old credits. */
export async function matchingBankPayments(tx: Tx, reference: string, fingerprint: string | null, excludeTopUpId?: string, excludeTransferId?: string, excludeOperationId?: string) {
  if (!reference.trim() && !fingerprint) return [];
  return tx.$queryRawUnsafe<DuplicatePaymentMatch[]>(`
    SELECT t.id, t.partner_company_id AS "partnerCompanyId", 'FINANCE_PAYMENT' AS status,
      t.reference AS reference, t.amount::text AS amount, t.currency_code AS "currencyCode",
      t.created_at AS "createdAt", coalesce(p.display_name, p.legal_name) AS "partnerName"
    FROM ${databaseSchemaSql}.partner_money_transfers t
    LEFT JOIN ${databaseSchemaSql}.finance_receipts r ON r.storage_key=t.receipt_storage_key
    LEFT JOIN ${databaseSchemaSql}.partner_companies p ON p.id = t.partner_company_id
    WHERE t.kind::text='PAYMENT' AND ($4::uuid IS NULL OR t.id<>$4::uuid) AND NOT EXISTS(SELECT 1 FROM ${databaseSchemaSql}.ledger_entries l JOIN ${databaseSchemaSql}.ledger_entries r ON r.reversal_of_id=l.id WHERE l.idempotency_key='partner-transfer:' || t.id::text) AND (regexp_replace(lower(coalesce(t.reference,'')),'\\s','','g')=$1 AND $1<>'' OR coalesce(r.fingerprint,(SELECT f.fingerprint FROM ${databaseSchemaSql}.wallet_receipt_fingerprints f WHERE f.receipt_id=r.id))=$2)
    UNION ALL SELECT w.id, w.partner_company_id AS "partnerCompanyId", 'WALLET_TOP_UP' AS status,
      w.reference AS reference, w.amount::text AS amount, w.currency_code AS "currencyCode",
      w.created_at AS "createdAt", coalesce(p.display_name, p.legal_name) AS "partnerName"
    FROM ${databaseSchemaSql}.wallet_top_up_requests w
    LEFT JOIN ${databaseSchemaSql}.finance_receipts r ON r.id=w.receipt_id
    LEFT JOIN ${databaseSchemaSql}.partner_companies p ON p.id = w.partner_company_id
    WHERE w.status NOT IN ('REJECTED','WITHDRAWN') AND ($3::uuid IS NULL OR w.id<>$3::uuid)
      AND (regexp_replace(lower(w.reference),'\\s','','g')=$1 AND $1<>'' OR coalesce(r.fingerprint,(SELECT f.fingerprint FROM ${databaseSchemaSql}.wallet_receipt_fingerprints f WHERE f.receipt_id=r.id))=$2)
    UNION ALL SELECT o.id, o.partner_company_id AS "partnerCompanyId", 'DIRECT_CREDIT' AS status,
      o.details->>'reference' AS reference, o.details->>'amount' AS amount, o.details->>'currency' AS "currencyCode",
      o.created_at AS "createdAt", coalesce(p.display_name, p.legal_name) AS "partnerName"
    FROM ${databaseSchemaSql}.financial_operations o
    LEFT JOIN ${databaseSchemaSql}.finance_receipts r ON r.id::text=o.details->>'receiptId'
    LEFT JOIN ${databaseSchemaSql}.partner_companies p ON p.id = o.partner_company_id
    WHERE o.action='ADMIN_ADJUSTMENT_CREDIT' AND ($5::uuid IS NULL OR o.id<>$5::uuid) AND (regexp_replace(lower(coalesce(o.details->>'reference','')),'\\s','','g')=$1 AND $1<>'' OR coalesce(r.fingerprint,(SELECT f.fingerprint FROM ${databaseSchemaSql}.wallet_receipt_fingerprints f WHERE f.receipt_id=r.id))=$2)
    LIMIT 30`, key(reference), fingerprint, excludeTopUpId ?? null, excludeTransferId ?? null, excludeOperationId ?? null);
}

export type EvidenceInput = {
  paymentEvidenceId?: string | undefined;
  bankReceivedAmount?: string | undefined;
  separatePaymentNote?: string | undefined;
  duplicatesVerified?: boolean | undefined;
};

/** Serialize by bank evidence across agencies and workflows, then enforce the receipt cap. */
export async function allocateBankPayment(tx: Tx, input: EvidenceInput & { partnerId: string; actorId: string; reference: string; receiptId?: string | null | undefined;
  currency: string; amount: string; sourceType: string; sourceId: string; excludeTopUpId?: string | undefined }) {
  const receipt = input.receiptId ? await tx.financeReceipt.findUnique({ where: { id: input.receiptId }, select: { fingerprint: true, partnerCompanyId: true } }) : null;
  if (receipt && receipt.partnerCompanyId !== input.partnerId) throw new PaymentEvidenceConflictError("The receipt belongs to another agency.");
  const locks = [databaseSchemaSql.replaceAll('"','')+":bank-reference:"+key(input.reference), ...(receipt?.fingerprint ? [databaseSchemaSql.replaceAll('"','')+":bank-proof:"+receipt.fingerprint] : [])].sort();
  for (const lock of locks) await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text", lock);
  const amount = minor(input.amount);
  if (amount <= 0n) throw new PaymentEvidenceConflictError("The allocated bank amount must be positive.");
  const previous = await tx.bankPaymentAllocation.findUnique({ where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } }, include: { evidence: true } });
  if (previous) {
    if (previous.evidence.partnerCompanyId !== input.partnerId || previous.evidence.currencyCode !== input.currency || minor(previous.amount.toFixed(2)) !== amount || (input.paymentEvidenceId && previous.evidenceId !== input.paymentEvidenceId))
      throw new PaymentEvidenceConflictError("This operation already has a different bank payment allocation.");
    return previous;
  }
  let evidence;
  if (input.paymentEvidenceId) {
    await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.bank_payment_evidence WHERE id=$1::uuid FOR UPDATE`,input.paymentEvidenceId);
    evidence = await tx.bankPaymentEvidence.findFirst({ where: { id: input.paymentEvidenceId, partnerCompanyId: input.partnerId, currencyCode: input.currency } });
    if (!evidence) throw new PaymentEvidenceConflictError("Select bank evidence for this agency and currency.");
    if (input.bankReceivedAmount && minor(input.bankReceivedAmount) !== minor(evidence.receivedAmount.toFixed(2))) throw new PaymentEvidenceConflictError("The verified bank receipt total cannot be changed during allocation.");
  } else {
    const existing = await tx.bankPaymentEvidence.findFirst({ where: { OR: [...(input.reference.trim() ? [{ referenceKey: key(input.reference) }] : []), ...(receipt?.fingerprint ? [{ fingerprint: receipt.fingerprint }] : [])] } });
    const historical = await matchingBankPayments(tx,input.reference,receipt?.fingerprint ?? null,input.excludeTopUpId, input.sourceType === "FINANCE_TRANSFER" ? input.sourceId : undefined, input.sourceType === "WALLET_DIRECT" ? input.sourceId : undefined);
    const separateNote = (
      input.separatePaymentNote?.trim() ||
      (input as unknown as { reason?: string }).reason?.trim() ||
      (input as unknown as { note?: string }).note?.trim() ||
      (input.duplicatesVerified ? "Distinct bank transfer verified by administrator" : "")
    );
    if ((existing || historical.length) && separateNote.length < 10)
      throw new PaymentEvidenceConflictError("Matching payment evidence already exists. Allocate its remaining amount, or verify that this is a separate bank payment. Do not credit the same receipt twice.");
    const total = minor(input.bankReceivedAmount ?? input.amount);
    if (total < amount) throw new PaymentEvidenceConflictError("The allocation exceeds the verified bank receipt.");
    evidence = await tx.bankPaymentEvidence.create({ data: { partnerCompanyId: input.partnerId, reference: input.reference.trim(), referenceKey: key(input.reference),
      fingerprint: receipt?.fingerprint ?? null, currencyCode: input.currency, receivedAmount: money(total), verifiedByUserId: input.actorId, separatePaymentNote: separateNote.length >= 10 ? separateNote : null } });
  }
  const used = await tx.bankPaymentAllocation.aggregate({ where: { evidenceId: evidence.id }, _sum: { amount: true } });
  if (minor(used._sum.amount?.toFixed(2) ?? "0") + amount > minor(evidence.receivedAmount.toFixed(2)))
    throw new PaymentEvidenceConflictError("This payment has insufficient unallocated funds. Review its Wallet and Finance allocations.");
  return tx.bankPaymentAllocation.create({ data: { evidenceId: evidence.id, sourceType: input.sourceType, sourceId: input.sourceId, amount: money(amount), allocatedByUserId: input.actorId } });
}

export const receiptFingerprint = (bytes: Buffer) => createHash("sha256").update(JSON.stringify(bytes.toString("base64"))).digest("hex");

export const bankEvidenceQuery = z.object({ search: z.string().trim().max(100).default(""),
  cursor: z.uuid().optional(), selectedId: z.uuid().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(), reference: z.string().max(160).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50) });
export async function bankPaymentEvidencePage(partnerCompanyId: string, query: z.infer<typeof bankEvidenceQuery>) {
  const base = { partnerCompanyId, ...(query.currency ? { currencyCode: query.currency } : {}),
    ...(query.reference ? { referenceKey: key(query.reference) } : {}) };
  const where = { ...base, ...(query.search ? { OR: [{ reference: { contains: query.search, mode: "insensitive" as const } },
    ...(z.uuid().safeParse(query.search).success ? [{ id: query.search }] : [])] } : {}) };
  const include = { allocations: { select: { amount: true } } } as const;
  const [found,total,selected] = await Promise.all([
    database.bankPaymentEvidence.findMany({ where, include, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: query.limit+1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}) }),
    database.bankPaymentEvidence.count({where}),
    query.selectedId ? database.bankPaymentEvidence.findFirst({where:{...base,id:query.selectedId},include}) : null,
  ]);
  const items=found.slice(0,query.limit);
  return { items,total,selected,nextCursor:found.length>query.limit ? items.at(-1)?.id ?? null : null };
}
