import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Synthetic fixtures are retained for EXPLAIN/browser checks. Never accepts the application schema.
const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
if (!testUrl || !schema || !/^fp_test_[a-z0-9_]+$/.test(schema)) {
  throw new Error("Use a migrated, isolated TEST_DATABASE_URL with an fp_test_ schema.");
}
process.env["DATABASE_URL"] = testUrl;
const numberOption = (name: string, fallback: number, max: number) => {
  const index = process.argv.indexOf(name);
  const value = index < 0 ? fallback : Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new Error(`Invalid ${name}.`);
  return value;
};
let volumes = { products: numberOption("--products", 1000, 10000),
  bookings: numberOption("--bookings", 10000, 100000), ledger: numberOption("--ledger", 100000, 1000000) };
const concurrency = numberOption("--concurrency", 10, 500);
const rounds = numberOption("--rounds", 20, 1000);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const { database, databaseSchemaSql } = await import("../database.js");
const { hashPassword } = await import("better-auth/crypto");
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const password = randomUUID() + "aA1!";
const hash = await hashPassword(password);
const reuseIndex = process.argv.indexOf("--reuse-partner");
const reuseId = reuseIndex >= 0 ? process.argv[reuseIndex + 1] : null;
const partner = reuseId ? await database.partnerCompany.findUniqueOrThrow({ where: { id: reuseId } }) :
  await database.partnerCompany.create({ data: { legalName: `Benchmark ${suffix}`, status: "ACTIVE" } });
if (reuseId) volumes = { products: await database.product.count(),
  bookings: await database.booking.count({ where: { partnerCompanyId: partner.id } }),
  ledger: await database.ledgerEntry.count({ where: { partnerCompanyId: partner.id } }) };
const actors = await Promise.all(["PLATFORM_ADMIN", "PARTNER_ADMIN"].map(async (role) => {
  const user = await database.user.create({ data: { role, name: "Synthetic benchmark actor", emailVerified: true,
    partnerCompanyId: role === "PARTNER_ADMIN" ? partner.id : null, email: `${role.toLowerCase()}-${suffix}@example.invalid` } });
  await database.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
  return user;
}));
const actor = actors[0]!;
if (!reuseId) {
const category = await database.productCategory.create({ data: { code: `PERF_${suffix.toUpperCase()}`, name: "Performance fixture" } });
const productIds = Array.from({ length: volumes.products }, () => randomUUID());
console.log(`Seeding isolated fixtures: ${JSON.stringify(volumes)}`);
for (let offset = 0; offset < volumes.products; offset += 1000) await database.product.createMany({
  data: productIds.slice(offset, offset + 1000).map((id, index) => ({ id, categoryId: category.id,
    code: `PERF_${suffix.toUpperCase()}_${offset + index}`, name: `Benchmark ${suffix} tour ${String(offset + index).padStart(5, "0")}`,
    bookingUnit: "PER_GROUP", status: "PUBLISHED", serviceLocation: "Cairo" })) });
for (let offset = 0; offset < volumes.bookings; offset += 1000) await database.booking.createMany({
  data: Array.from({ length: Math.min(1000, volumes.bookings - offset) }, (_, index) => {
    const ordinal = offset + index;
    return { partnerCompanyId: partner.id, productId: productIds[ordinal % productIds.length]!,
      officialReference: `PERF-${suffix}-${ordinal}`, leadGuestName: ordinal === 0 ? `needle-${suffix}` : `Synthetic guest ${ordinal}`,
      approvalStatus: ordinal % 2 ? "CONFIRMED" as const : "SUBMITTED" as const,
      adultCount: 2, serviceDate: new Date(Date.UTC(2027, 0, 1 + ordinal % 90)), pickupHotelName: "Synthetic pickup hotel",
      submittedAt: new Date(Date.UTC(2026, 8, 1, 0, 0, ordinal)), createdByUserId: actor.id, updatedByUserId: actor.id };
  }) });
for (let offset = 0; offset < volumes.ledger; offset += 2000) {
  await database.ledgerEntry.createMany({ data: Array.from({ length: Math.min(2000, volumes.ledger - offset) }, (_, index) => {
    const ordinal = offset + index;
    return { partnerCompanyId: partner.id, currencyCode: "USD", signedAmount: ordinal % 2 ? "-1.00" : "1.00",
      type: ordinal % 2 ? "PARTNER_PAYMENT" as const : "MANUAL_ADJUSTMENT" as const, origin: "PLATFORM_ADMIN" as const,
      sourceEntityType: "BENCHMARK", sourceEntityId: randomUUID(), postedAt: new Date(Date.UTC(2026, 0, 1 + ordinal % 240)),
      createdByUserId: actor.id, idempotencyKey: `benchmark:${suffix}:${ordinal}` };
  }) });
  if (offset % 20000 === 0) console.log(`Ledger fixtures: ${Math.min(offset + 2000, volumes.ledger)}/${volumes.ledger}`);
}
}
for (const table of ["bookings", "products", "ledger_entries", "partner_due_pending_entries", "ledger_daily_totals"]) {
  await database.$executeRawUnsafe(`ANALYZE ${databaseSchemaSql}."${table}"`);
}
const { PartnerPaymentTermsService } = await import("../modules/finance/partner-payment-terms.service.js");
const terms = new PartnerPaymentTermsService();
const timed = async (work: () => Promise<unknown>) => { const started = performance.now(); await work(); return performance.now() - started; };
const dueColdMs = await timed(() => terms.dues(partner.id));
const dueWarmMs = await timed(() => terms.dues(partner.id));
await database.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD", signedAmount: "10.00",
  type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", sourceEntityType: "BENCHMARK", sourceEntityId: randomUUID(),
  idempotencyKey: `benchmark:${suffix}:incremental` } });
const dueIncrementalMs = await timed(() => terms.dues(partner.id));
const plans: Record<string, unknown> = {};
for (const [name, sql, parameters] of [
  ["booking_first_page", `SELECT id, submitted_at FROM ${databaseSchemaSql}.bookings WHERE partner_company_id = $1::uuid AND approval_status NOT IN ('DRAFT', 'CHANGES_REQUESTED') ORDER BY submitted_at DESC, id DESC LIMIT 50`, [partner.id]],
  ["ledger_first_page", `SELECT id, posted_at FROM ${databaseSchemaSql}.ledger_entries WHERE partner_company_id = $1::uuid ORDER BY posted_at DESC, id DESC LIMIT 50`, [partner.id]],
  ["guest_text_search", `SELECT id FROM ${databaseSchemaSql}.bookings WHERE lead_guest_name ILIKE $1 LIMIT 10`, [`%needle-${reuseId ? partner.legalName.split(" ").at(-1) : suffix}%`]],
  ["report_closing_balance", `SELECT currency_code, SUM(signed_amount) FROM ${databaseSchemaSql}.ledger_entries WHERE partner_company_id = $1::uuid AND posted_at < $2::timestamptz GROUP BY currency_code`, [partner.id, new Date("2026-10-01T00:00:00Z")]],
  ["report_projected_balance", `SELECT currency_code, SUM(signed_amount) FROM ${databaseSchemaSql}.ledger_daily_totals WHERE partner_company_id = $1::uuid AND posted_day < $2::date GROUP BY currency_code`, [partner.id, "2026-10-01"]],
] as const) plans[name] = await database.$queryRawUnsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, ...parameters);

const originalInfo = console.info;
const requestLogs = new Map<string, { dbOperations: number; dbOperationMs: number }>();
console.info = (value: unknown) => {
  if (typeof value !== "string") return;
  try { const log = JSON.parse(value);
    if (log.event === "http_request") requestLogs.set(log.requestId, log);
  } catch { /* Ignore unrelated logs in this synthetic run. */ }
};
const { createApp } = await import("../app.js");
const server = createServer(createApp());
server.listen({ port: 0, host: "127.0.0.1", backlog: 1024 });
await once(server, "listening");
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
try {
  const cookies = await Promise.all(actors.map(async (user) => {
    const response = await fetch(`${origin}/api/auth/sign-in/email`, { method: "POST",
      headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000" },
      body: JSON.stringify({ email: user.email, password }) });
    if (!response.ok) throw new Error(`Benchmark sign-in failed: ${response.status}`);
    const cookie = response.headers.getSetCookie().find((value) => value.includes("session_token"))?.split(";", 1)[0];
    if (!cookie) throw new Error("Missing benchmark session.");
    return cookie;
  }));
  const routes = [
    ["overview", "/api/platform/overview", cookies[0]!],
    ["bookings", `/api/platform/bookings/submitted?cursorPage=1&pageSize=50&partnerCompanyId=${partner.id}`, cookies[0]!],
    ["pickup", "/api/platform/bookings/pickup-desk?paged=1", cookies[0]!],
    ["ledger", `/api/platform/finance/partners/${partner.id}/ledger?paged=1`, cookies[0]!],
    ["products", "/api/platform/catalog/products?paged=1", cookies[0]!],
    ["approvals", "/api/platform/bookings/submitted?queue=1&cursorPage=1&pageSize=25", cookies[0]!],
    ["reports", `/api/platform/reports/summary?from=2027-01-01&to=2027-03-31&partnerCompanyId=${partner.id}`, cookies[0]!],
    ["search", `/api/platform/search?paged=1&limit=25&q=needle-${reuseId ? partner.legalName.split(" ").at(-1) : suffix}`, cookies[0]!],
    ["language_metadata", "/api/localization/metadata", cookies[0]!],
    ["partner_catalog", "/api/partner/catalog?paged=1", cookies[1]!],
  ] as const;
  const samples: Record<string, number[]> = Object.fromEntries(routes.map(([name]) => [name, []]));
  const operations: Record<string, number[]> = Object.fromEntries(routes.map(([name]) => [name, []]));
  const errors: Record<string, number> = {};
  let next = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < rounds * routes.length) {
      const index = next++;
      const [name, path, cookie] = routes[index % routes.length]!;
      const before = performance.now();
      try {
        const response = await fetch(origin + path, { headers: { cookie } });
        await response.arrayBuffer();
        const log = requestLogs.get(response.headers.get("x-request-id") ?? "");
        if (log) operations[name]!.push(log.dbOperations);
        if (!response.ok) errors[`${name}:${response.status}`] = (errors[`${name}:${response.status}`] ?? 0) + 1;
      } catch (error) {
        const code = (error as { cause?: { code?: string } }).cause?.code ?? "TRANSPORT_ERROR";
        errors[`${name}:${code}`] = (errors[`${name}:${code}`] ?? 0) + 1;
      } finally { samples[name]!.push(performance.now() - before); }
    }
  }));
  const elapsedMs = performance.now() - started;
  const percentile = (values: number[], fraction: number) => Math.round([...values].sort((a, b) => a - b)
    [Math.max(0, Math.ceil(values.length * fraction) - 1)]! * 100) / 100;
  const result = { date: new Date().toISOString(), kind: "local synthetic API test", node: process.version,
    schema, fixture: { partnerId: partner.id, suffix }, volumes, concurrency, requests: next, poolMax: Number(process.env["DATABASE_POOL_MAX"] ?? 5),
    elapsedMs: Math.round(elapsedMs), requestsPerSecond: Math.round(next * 100000 / elapsedMs) / 100,
    errors, dues: { initialState: reuseId ? "existing projection" : "first replay", coldMs: dueColdMs, warmMs: dueWarmMs, incrementalMs: dueIncrementalMs },
    routes: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name,
      { samples: values.length, p50Ms: percentile(values, .5), p95Ms: percentile(values, .95), p99Ms: percentile(values, .99),
        dbOperationsP50: operations[name]?.length ? percentile(operations[name], .5) : null }])), plans };
  await mkdir(resolve(root, "docs/performance-results"), { recursive: true });
  const output = resolve(root, `docs/performance-results/synthetic-${suffix}.json`);
  await writeFile(output, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ output, requests: next, errors, dues: result.dues, routes: result.routes }, null, 2));
  if (Object.keys(errors).length) process.exitCode = 1;
} finally {
  console.info = originalInfo;
  await new Promise<void>((done) => server.close(() => done()));
  await database.$disconnect();
}
