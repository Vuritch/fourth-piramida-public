import { financePeriod, hasPermission, type FinancePeriodInput } from "@fourth-piramida/access";
import type { Request, Response } from "express";
import { database, databaseSchemaSql as s } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { WalletError } from "../wallet/wallet-core.js";

type ExportRow = { at: Date; postedAt: Date; kind: string; reference: string; currency: string; amount: string; note: string };
const cell = (value: string) => `"${(/^[\s\u0000-\u001f]*[=+@-]/.test(value) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(value) ? "'" : "") + value.replaceAll('"', '""')}"`;
const csvRow = (values: string[]) => values.map(cell).join(",") + "\r\n";

/** One repeatable snapshot, 500 rows per fetch, with backpressure and cancellation. */
export async function writeFinanceCsv(partnerId: string, input: FinancePeriodInput, emit: (chunk: string) => Promise<void>, signal?: AbortSignal) {
  const access = requestAccess.getStore();
  if (access && (access.workspace === "PARTNER" && access.partnerCompanyId !== partnerId || !access.owner && (access.bookingScope !== "ALL" || !hasPermission(access, "finance.export"))))
    throw new WalletError("FINANCE_EXPORT_FORBIDDEN", "You do not have permission to export this company's Finance history.", 403);
  const period = financePeriod(input);
  await database.$transaction(async tx => {
    signal?.throwIfAborted();
    await tx.$executeRawUnsafe(`DECLARE finance_export NO SCROLL CURSOR FOR
      SELECT at,posted_at AS "postedAt",kind,reference,currency,amount,note FROM (
        SELECT COALESCE(original.posted_at,e.posted_at) AS at,e.posted_at,e.id,0 AS lane,e.type::text AS kind,
          COALESCE(b.official_reference,'') AS reference,e.currency_code::text AS currency,e.signed_amount::text AS amount,COALESCE(e.memo,'') AS note
        FROM ${s}.ledger_entries e
        LEFT JOIN ${s}.bookings b ON b.id=e.booking_id
        LEFT JOIN ${s}.monthly_finance_sources ms ON ms.transfer_entry_id=e.id
        LEFT JOIN ${s}.ledger_entries original ON original.id=ms.ledger_entry_id
        WHERE e.partner_company_id=$1::uuid
        UNION ALL
        SELECT p.occurred_at,p.occurred_at,p.id,1,'PAYMENT_ADDED_TO_WALLET',COALESCE(p.reference,''),p.currency_code::text,p.amount::text,COALESCE(p.note,'')
        FROM ${s}.partner_money_transfers p WHERE p.partner_company_id=$1::uuid AND p.kind='PAYMENT'
          AND NOT EXISTS (SELECT 1 FROM ${s}.ledger_entries e WHERE e.partner_company_id=$1::uuid AND e.source_entity_type='PARTNER_MONEY_TRANSFER' AND e.source_entity_id=p.id)
        UNION ALL
        SELECT o.created_at,o.created_at,p.id,2,'PAYMENT_REVERSED',o.source_id::text,p.currency_code::text,p.signed_amount::text,o.reason
        FROM ${s}.financial_operations o JOIN ${s}.financial_postings p ON p.operation_id=o.id AND p.account='WALLET'
        WHERE o.partner_company_id=$1::uuid AND o.action='VERIFIED_WALLET_PAYMENT_REVERSED'
      ) events WHERE ($2::timestamptz IS NULL OR at >= $2::timestamptz) AND ($3::timestamptz IS NULL OR at < $3::timestamptz)
      ORDER BY at,lane,id`, partnerId, period.from, period.to);
    await emit("\uFEFF" + csvRow(["Date of billing source (UTC)", "Event", "Reference", "Currency", "Amount", "Note", "Actual posting timestamp (UTC)", "Billing calendar", "Activity attribution"]));
    for (;;) {
      signal?.throwIfAborted();
      const rows = await tx.$queryRawUnsafe<ExportRow[]>("FETCH FORWARD 500 FROM finance_export");
      if (!rows.length) break;
      await emit(rows.map(row => csvRow([row.at.toISOString(), row.kind, row.reference, row.currency, row.amount, row.note, row.postedAt.toISOString(), "Africa/Cairo", "SOURCE_BILLING_MONTH"])).join(""));
    }
    await tx.$executeRawUnsafe("CLOSE finance_export");
  }, { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 120000 });
}

export async function sendFinanceCsv(_request: Request, response: Response, partnerId: string, input: FinancePeriodInput) {
  const abort = new AbortController();
  const close = () => { if (!response.writableFinished) abort.abort(); };
  response.on("close", close);
  try {
    await writeFinanceCsv(partnerId, input, async chunk => {
      abort.signal.throwIfAborted();
      if (!response.headersSent) response.set({ "Cache-Control": "private, no-store", "Content-Disposition": "attachment; filename=finance.csv", "Content-Type": "text/csv; charset=utf-8" });
      if (!response.write(chunk)) await new Promise<void>((resolve, reject) => {
        const cleanup = () => { response.off("drain", drain); response.off("error", error); abort.signal.removeEventListener("abort", cancelled); };
        const drain = () => { cleanup(); resolve(); }, error = (failure: Error) => { cleanup(); reject(failure); }, cancelled = () => { cleanup(); reject(new Error("Export cancelled.")); };
        response.once("drain", drain); response.once("error", error); abort.signal.addEventListener("abort", cancelled, { once: true });
        if (abort.signal.aborted) cancelled();
      });
    }, AbortSignal.any([abort.signal, AbortSignal.timeout(120000)]));
    response.end();
  } catch (error) { if (response.headersSent) response.destroy(error instanceof Error ? error : undefined); else throw error; }
  finally { response.off("close", close); }
}

/** Small-fixture adapter for calculation/integration checks; HTTP uses streaming. */
export async function financeCsv(partnerId: string, input: FinancePeriodInput) {
  const chunks: string[] = [];
  await writeFinanceCsv(partnerId, input, async chunk => { chunks.push(chunk); });
  return chunks.join("");
}
