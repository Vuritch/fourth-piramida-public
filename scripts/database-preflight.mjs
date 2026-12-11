import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const requireDatabase = createRequire(new URL("../packages/database/package.json", import.meta.url));
requireDatabase("dotenv").config({ path: new URL("../.env", import.meta.url), quiet: true });
const { Client } = requireDatabase("pg");
const url = new URL(process.env.DATABASE_URL);
const schema = url.searchParams.get("schema") ?? "public";
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) throw new Error("Invalid schema.");
const client = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
const q = (sql, values = []) => client.query(sql, values).then((result) => result.rows);
const s = `"${schema}"`;
try {
  await client.connect(); await client.query("BEGIN READ ONLY");
  await client.query("SET LOCAL statement_timeout = '10s'");
  const result = { checkedAt: new Date().toISOString(), schema, version: (await q("SHOW server_version"))[0],
    migrations: await q(`SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS applied, count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS failed, count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS rolled_back FROM ${s}._prisma_migrations`),
    constraints: await q("SELECT c.conname AS name, c.convalidated AS validated, t.relname AS table FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=$1 AND c.contype IN ('c','x') ORDER BY t.relname,c.conname", [schema]),
    capacity: await q(`SELECT capacity_mode::text AS mode, count(*)::int AS products, count(*) FILTER (WHERE default_capacity IS NOT NULL)::int AS defaults FROM ${s}.product_availability_policies GROUP BY 1`),
    legacyHolds: await q(`SELECT count(*)::int AS active_legacy_holds_under_unlimited_policy FROM ${s}.capacity_reservations r JOIN ${s}.product_availability_policies p ON p.product_id=r.product_id WHERE r.status IN ('HELD','CONFIRMED') AND r.capacity_mode <> 'UNLIMITED' AND p.capacity_mode='UNLIMITED'`),
    datedLimits: await q(`SELECT count(*)::int AS dated_capacity_limits FROM ${s}.product_date_overrides WHERE capacity_limit IS NOT NULL`),
    invalidModes: await q(`SELECT (SELECT count(*) FROM ${s}.products WHERE guide_language_mode NOT IN ('NONE','REQUIRED'))::int AS guide_modes, (SELECT count(*) FROM ${s}.bookings WHERE customer_collection_mode NOT IN ('PARTNER','FOURTH_PIRAMIDA') OR readiness_status NOT IN ('PENDING','NOT_READY','READY','READY_WITH_WAIVER'))::int AS booking_modes`),
    pricing: {}, indexes: await q("SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname=$1 AND tablename = ANY($2) ORDER BY tablename,indexname", [schema, ["bookings", "notifications", "ledger_entries", "product_base_prices", "commercial_fx_rates", "partner_product_price_overrides"]]),
    notificationPlan: [],
  };
  for (const table of ["product_base_prices", "partner_product_price_overrides", "commercial_fx_rates"]) {
    const keys = table === "commercial_fx_rates" ? ["currency_code"] : table === "product_base_prices" ? ["product_id", "charge_unit"] : ["product_id", "partner_company_id", "charge_unit"];
    result.pricing[table] = await q(`SELECT count(*)::int AS rows, count(*) FILTER (WHERE effective_to <= effective_from)::int AS invalid_windows, count(*) FILTER (WHERE currency_code NOT IN (SELECT code FROM ${s}.settlement_currencies))::int AS unknown_currencies FROM ${s}.${table}`);
    result.pricing[table][0].overlapping_windows = (await q(`SELECT count(*)::int AS count FROM ${s}.${table} a JOIN ${s}.${table} b ON a.id < b.id AND ${keys.map((key) => `a.${key}=b.${key}`).join(" AND ")} AND tstzrange(a.effective_from, a.effective_to, '[)') && tstzrange(b.effective_from, b.effective_to, '[)')`))[0].count;
  }
  const busiest = (await q(`SELECT recipient_user_id, count(*)::int AS rows FROM ${s}.notifications WHERE archived_at IS NULL GROUP BY recipient_user_id ORDER BY count(*) DESC LIMIT 1`))[0];
  result.notificationSampleRows = busiest?.rows ?? 0;
  if (busiest) result.notificationPlan = await q(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM ${s}.notifications WHERE recipient_user_id=$1 AND archived_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 21`, [busiest.recipient_user_id]);
  result.baseCurrencies = await q(`SELECT currency_code, count(*)::int AS rows FROM ${s}.product_base_prices GROUP BY 1`);
  result.legacyStatementMismatches = await q(`SELECT s.id, s.status::text AS status, s.currency_code, s.opening_balance::text, s.closing_balance::text, COALESCE(sum(l.signed_amount),0)::text AS lines_total FROM ${s}.partner_statements s LEFT JOIN ${s}.partner_statement_lines l ON l.statement_id=s.id WHERE s.issued_at IS NOT NULL GROUP BY s.id HAVING s.closing_balance <> s.opening_balance + COALESCE(sum(l.signed_amount),0) ORDER BY s.id`);
  result.statementReconciliation = await q(`SELECT count(*) FILTER (WHERE reconciliation_valid)::int AS recorded_corrections, count(*) FILTER (WHERE unresolved)::int AS unresolved FROM ${s}.financial_statement_integrity`);
  result.foreignKeys = await q(`WITH fks AS (SELECT c.* FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE c.contype='f' AND n.nspname=$1)
    SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid=fks.conrelid AND i.indisvalid AND i.indisready AND i.indpred IS NULL
      AND ARRAY(SELECT key FROM unnest(i.indkey) WITH ORDINALITY AS keys(key,ordinal) WHERE ordinal <= cardinality(fks.conkey) ORDER BY ordinal)::smallint[]=fks.conkey))::int AS missing_leading_indexes FROM fks`, [schema]);
  result.capacitySnapshotReview = await q(`SELECT count(*)::int AS reviewed_products, COALESCE(sum((detail::json->>'activeLegacySnapshotCount')::int),0)::int AS preserved_active_snapshots FROM ${s}.administrative_audit_events WHERE action='LEGACY_CAPACITY_SNAPSHOTS_REVIEWED'`);
  await client.query("ROLLBACK");
  writeFileSync(new URL("../docs/performance-results/audit-db-preflight.json", import.meta.url), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify({ event: "database_preflight", schema, invalidModes: result.invalidModes, pricing: result.pricing, unvalidatedConstraints: result.constraints.filter((row) => !row.validated).length, legacyStatementMismatches: result.legacyStatementMismatches.length, output: "docs/performance-results/audit-db-preflight.json" }));
} finally { await client.end(); }
