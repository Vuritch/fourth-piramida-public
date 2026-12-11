import fs from "node:fs";
import path from "node:path";
import { database as db, databaseSchemaSql as s } from "../database.js";
import { withShowcaseFinanceFixture } from "./showcase-finance-fixture.js";
import { inspectBookingLifecycle } from "../modules/bookings/booking-lifecycle-integrity.js";
import { inspectBookingReadiness } from "../modules/bookings/booking-readiness-integrity.js";
import { inspectWalletIntegrity } from "../modules/wallet/wallet-integrity.js";
import { checkFinancialIntegrity } from "../operational-jobs.js";
import { monthlyFinanceSummary } from "../modules/finance/monthly-finance.service.js";
import { env } from "../env.js";

const identifier = (value: string) => `"${value.replaceAll('"', '""')}"`;
export async function verifyMassiveProject(dir: string) {
  const plan = JSON.parse(fs.readFileSync(path.join(dir, "preparation.json"), "utf8"));
  const schema = s.replaceAll('"', '');
  if (schema !== plan.targetSchema) throw Error("Verification requires the prepared schema.");
  if (!plan.active) await withShowcaseFinanceFixture(async tx => {
    await tx.$executeRawUnsafe(`DELETE FROM ${s}.access_roles r WHERE r.id IN(SELECT id FROM ${identifier(plan.sourceSchema)}.access_roles) AND NOT EXISTS(SELECT 1 FROM ${s}."user" u WHERE u.access_role_id=r.id)`);
    await tx.$executeRawUnsafe(`UPDATE ${s}.product_translations t SET name=CASE WHEN t.locale='en' THEN p.name ELSE t.name||' · '||right(p.code,3) END FROM ${s}.products p WHERE p.id=t.product_id AND p.code LIKE 'SHOWCASE_%' AND (t.locale='en' OR right(t.name,3)<>right(p.code,3))`);
    // Finish import-time derived records before any application or worker can see the dataset.
    await tx.$executeRawUnsafe(`UPDATE ${s}.bookings SET readiness_status=CASE WHEN jsonb_array_length(missing_requirements)=0 THEN 'READY' WHEN service_starts_at<=now()+interval '12 hours' THEN 'NOT_READY' ELSE 'PENDING' END,readiness_evaluated_at=now(),readiness_evaluated_revision=readiness_input_revision WHERE official_reference LIKE 'UP-%' AND approval_status='CONFIRMED' AND exception_status='NONE' AND completion_status<>'COMPLETED'`);
    await tx.$executeRawUnsafe(`INSERT INTO ${s}.booking_readiness_work(booking_id,requested_revision,status,next_attempt_at,deadline_at)
      SELECT id,readiness_input_revision,'PENDING',CASE WHEN service_starts_at-interval '12 hours'>now() THEN service_starts_at-interval '12 hours' ELSE service_starts_at END,service_starts_at-interval '12 hours' FROM ${s}.bookings
      WHERE official_reference LIKE 'UP-%' AND approval_status='CONFIRMED' AND exception_status='NONE' AND completion_status<>'COMPLETED' AND jsonb_array_length(missing_requirements)>0
      ON CONFLICT(booking_id) DO UPDATE SET requested_revision=EXCLUDED.requested_revision,status='PENDING',next_attempt_at=EXCLUDED.next_attempt_at,deadline_at=EXCLUDED.deadline_at`);
    await tx.$executeRawUnsafe(`UPDATE ${s}.chat_messages m SET created_at=timestamp with time zone '2026-02-01 08:00:00+00'+(now()-timestamp with time zone '2026-02-01 08:00:00+00')*((m.sequence-1)::double precision/greatest(c.sequence-1,1)) FROM ${s}.chat_conversations c WHERE c.id=m.conversation_id`);
    await tx.$executeRawUnsafe(`WITH tags AS(SELECT array_agg(id ORDER BY label) ids FROM ${s}.booking_tags), selected AS(SELECT b.id,ARRAY[t.ids[1+(abs(hashtext(b.id::text)::bigint)%array_length(t.ids,1))::int]] tag_ids FROM ${s}.bookings b CROSS JOIN tags t WHERE b.official_reference LIKE 'DM-%' OR b.official_reference LIKE 'UP-%') UPDATE ${s}.bookings b SET tag_ids=x.tag_ids FROM selected x WHERE b.id=x.id`);
    const legacy = await tx.booking.findMany({ where: { officialReference: { startsWith: "NS-" } }, include: { product: { select: { durationMinutes: true } }, commercialSnapshot: true } });
    for (const b of legacy) {
      const starts = new Date("2026-11-09T07:00:00Z"), confirmed = new Date("2026-11-08T12:00:00Z"), ends = new Date(starts.getTime() + (b.product?.durationMinutes ?? 180) * 60000);
      await tx.booking.update({ where: { id: b.id }, data: { departureLocalTime: "09:00", confirmedAt: confirmed, submittedAt: new Date("2026-11-08T11:00:00Z"), serviceStartsAt: starts, serviceEndsAt: ends, financialPostedAt: ends, documentClosedAt: ends } });
      const detail = JSON.parse(JSON.stringify(b.commercialSnapshot!.details));
      detail.serviceTiming = { serviceStartsAt: starts.toISOString(), serviceEndsAt: ends.toISOString(), durationMinutes: b.product?.durationMinutes ?? 180, timeZone: "Africa/Cairo" };
      if (detail.exceptionPolicy) detail.exceptionPolicy.serviceStartsAt = starts.toISOString();
      await tx.bookingCommercialSnapshot.update({ where: { bookingId: b.id }, data: { confirmedAt: confirmed, details: detail } });
      await tx.capacityReservation.update({ where: { bookingId: b.id }, data: { departureLocalTime: "09:00" } });
    }
    await tx.partnerDueState.updateMany({ data: { requiresRebuild: true, revision: { increment: 1 } } });
    await tx.$executeRawUnsafe(`SELECT ${s}.rebuild_booking_search_documents($1,NULL)`, schema);
  });
  const tables = await db.$queryRawUnsafe<{ tablename: string }[]>("SELECT tablename FROM pg_tables WHERE schemaname=$1 AND tablename<>'_prisma_migrations' ORDER BY tablename", schema);
  for (const row of tables) await db.$executeRawUnsafe(`ANALYZE ${s}.${identifier(row.tablename)}`);
  const foreignKeys = await db.$queryRawUnsafe<{ name: string; query: string }[]>(`SELECT con.conname name,format('SELECT count(*)::int missing FROM %I.%I c WHERE %s AND NOT EXISTS(SELECT 1 FROM %I.%I p WHERE %s)',ns.nspname,cl.relname,string_agg(format('c.%I IS NOT NULL',a.attname),' AND ' ORDER BY k.ord),pn.nspname,pc.relname,string_agg(format('p.%I=c.%I',pa.attname,a.attname),' AND ' ORDER BY k.ord)) query
    FROM pg_constraint con JOIN pg_class cl ON cl.oid=con.conrelid JOIN pg_namespace ns ON ns.oid=cl.relnamespace JOIN pg_class pc ON pc.oid=con.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace CROSS JOIN LATERAL unnest(con.conkey,con.confkey) WITH ORDINALITY k(a,p,ord) JOIN pg_attribute a ON a.attrelid=cl.oid AND a.attnum=k.a JOIN pg_attribute pa ON pa.attrelid=pc.oid AND pa.attnum=k.p WHERE con.contype='f' AND ns.nspname=$1 GROUP BY con.oid,con.conname,ns.nspname,cl.relname,pn.nspname,pc.relname`, schema);
  const orphanFindings = [];
  for (const fk of foreignKeys) { const result = await db.$queryRawUnsafe<{ missing: number }[]>(fk.query); if (result[0]?.missing) orphanFindings.push({ constraint: fk.name, missing: result[0].missing }); }
  const lifecycle = await inspectBookingLifecycle(db), readiness = await inspectBookingReadiness(db), wallet = await inspectWalletIntegrity(), finance = await checkFinancialIntegrity();
  const preservedIds = plan.preservedUsers.map((u: { id: string }) => u.id);
  const credentialRows = await db.$queryRawUnsafe<{ fingerprint: string }[]>(`SELECT md5(coalesce(string_agg(row_to_json(a)::text,'' ORDER BY a.id),'')) fingerprint FROM ${s}.account a WHERE user_id=ANY($1::uuid[])`, preservedIds);
  const credentialsUnchanged = credentialRows[0]?.fingerprint === plan.accountFingerprint;
  const uploads = await db.storedUpload.findMany({ where: { state: "STORED" } }), storageProblems = [];
  for (const upload of uploads) {
    const root = upload.namespace === "product-images" ? env.PRODUCT_IMAGE_DIRECTORY ?? ".local/product-images" : upload.namespace === "booking-documents" ? env.DOCUMENT_LOCAL_DIR ?? ".local/documents" : path.join(env.DOCUMENT_LOCAL_DIR ?? ".local/documents", upload.namespace);
    const file = path.resolve(root, upload.storageKey);
    try { const info = fs.statSync(file); if (BigInt(info.size) !== upload.byteSize) storageProblems.push({ namespace: upload.namespace, storageKey: upload.storageKey, issue: "SIZE_MISMATCH" }); }
    catch { storageProblems.push({ namespace: upload.namespace, storageKey: upload.storageKey, issue: "MISSING" }); }
  }
  const summaries = [];
  for (const user of await db.user.findMany({ where: { role: "PARTNER_ADMIN" }, orderBy: { email: "asc" } })) {
    const summary = await monthlyFinanceSummary(user.partnerCompanyId!);
    summaries.push({ email: user.email, partnerId: user.partnerCompanyId, walletUsd: summary.walletUsd, currentMonthDueUsd: summary.current.amountUsd, overdueUsd: summary.overdueUsd, warningEnabled: summary.warningEnabled, warningActive: summary.warningActive, pendingClose: summary.pendingClose, historicalSettlements: summary.settlements.length, overdueMonths: [...new Set(summary.overdue.map(r => r.billingMonth))] });
  }
  const counts: Record<string, number> = {};
  for (const row of tables) { const result = await db.$queryRawUnsafe<{ count: number }[]>(`SELECT count(*)::int count FROM ${s}.${identifier(row.tablename)}`); counts[row.tablename] = result[0]!.count; }
  const rowCount = Object.values(counts).reduce((n, v) => n + v, 0);
  const test1 = summaries.find(r => r.email === "test1@gmail.com")!, lab = summaries.find(r => r.email === "finance.lab@fourthpiramida.com")!, settled = summaries.find(r => r.email === "settled.demo@fourthpiramida.test")!;
  const passed = credentialsUnchanged && storageProblems.length === 0 && orphanFindings.length === 0 && lifecycle.findingCount === 0 && readiness.affectedBookings === 0 && wallet.clean && !finance.projectionMismatches && !finance.statementMismatches && !test1.warningEnabled && !test1.warningActive && Number(test1.walletUsd) < 0 && lab.warningActive && Number(settled.walletUsd) > 0 && !settled.warningActive && counts["bookings"]! >= 20000;
  const result = { schema, passed, checkedAt: new Date().toISOString(), rowCount, counts, credentialsUnchanged, foreignKeysChecked: foreignKeys.length, orphanFindings, storedFilesChecked: uploads.length, storageProblems, lifecycle, readiness, wallet, finance, summaries };
  fs.writeFileSync(path.join(dir, "verified.json"), JSON.stringify(result, (_, v) => typeof v === "bigint" ? v.toString() : v, 2));
  console.log(JSON.stringify({ schema, passed, rowCount, credentialsUnchanged, foreignKeysChecked: foreignKeys.length, orphanFindings, lifecycleFindings: lifecycle.findingCount, readinessFindings: readiness.affectedBookings, walletClean: wallet.clean, finance, summaries }, null, 2));
  if (!passed) throw Error("Dataset verification failed. The active app has not been switched.");
  return result;
}
