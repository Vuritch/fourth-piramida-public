import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(new URL("../packages/database/package.json", import.meta.url));
const settings = {};
require("dotenv").config({ path: path.join(root, ".env"), processEnv: settings, quiet: true });
const source = new URL(settings.DATABASE_URL);
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(source.hostname)) throw Error("Local non-production database required.");
const sourceSchema = source.searchParams.get("schema");
if (!/^fp_demo_[a-z0-9_]+$/.test(sourceSchema ?? "")) throw Error("The active schema must be a disposable fp_demo_* schema.");
const evidence = path.join(root, ".local", "massive-demo");
fs.mkdirSync(evidence, { recursive: true });
const file = path.join(evidence, "preparation.json");
const { Client } = require("pg");
const client = new Client({ connectionString: source.href });
await client.connect();
const q = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw Error("Invalid SQL identifier"); return `"${s}"`; };
try {
  if (process.argv.includes("--prepare")) {
    if (fs.existsSync(file)) throw Error("A prepared dataset already exists. Review its preparation.json before creating another.");
    const users = (await client.query(`SELECT u.id,u.email,u.name,u.role,u.partner_company_id,u.access_role_id FROM ${q(sourceSchema)}."user" u WHERE lower(u.email)=ANY($1::text[])`, [["test@gmail.com", "test1@gmail.com", "finance.lab@fourthpiramida.com"]])).rows;
    if (users.length !== 3 || users.filter(u => u.role === "PLATFORM_ADMIN").length !== 1 || users.filter(u => u.role === "PARTNER_ADMIN").length !== 2) throw Error("The three required accounts were not resolved uniquely.");
    const ids = users.map(u => u.id), companies = users.map(u => u.partner_company_id).filter(Boolean);
    const targetSchema = `fp_demo_massive_${Date.now()}`;
    const target = new URL(source); target.searchParams.set("schema", targetSchema);
    const fingerprint = async (schema) => (await client.query(`SELECT md5(coalesce(string_agg(row_to_json(a)::text,'' ORDER BY a.id),'')) fingerprint FROM ${q(schema)}.account a WHERE user_id=ANY($1::uuid[])`, [ids])).rows[0].fingerprint;
    const before = await fingerprint(sourceSchema);
    await client.query(`CREATE SCHEMA ${q(targetSchema)}`);
    const migration = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["--filter", "@fourth-piramida/database", "db:migrate:deploy"], { cwd: root, env: { ...process.env, DATABASE_URL: target.href }, shell: process.platform === "win32", encoding: "utf8", windowsHide: true });
    fs.writeFileSync(path.join(evidence, "migrations.log"), (migration.stdout ?? "") + (migration.stderr ?? ""));
    if (migration.status !== 0) throw Error("Fresh-schema migration failed. See migrations.log.");
    const copy = async (table, where, args = [], conflict = "") => client.query(`INSERT INTO ${q(targetSchema)}.${q(table)} SELECT (json_populate_record(NULL::${q(targetSchema)}.${q(table)},row_to_json(t))).* FROM ${q(sourceSchema)}.${q(table)} t ${where} ${conflict}`, args);
    await client.query("BEGIN");
    try {
      // Only authentication/profile/configuration data is retained, never old business history.
      await copy("platform_languages", "", [], "ON CONFLICT (code) DO NOTHING");
      await client.query(`UPDATE ${q(targetSchema)}.platform_languages n SET is_enabled=o.is_enabled,is_default=o.is_default,is_source=o.is_source,require_business_content=o.require_business_content FROM ${q(sourceSchema)}.platform_languages o WHERE n.code=o.code`);
      await copy("partner_companies", "WHERE t.id=ANY($1::uuid[])", [companies]);
      await copy("access_roles", "WHERE t.id=ANY($1::uuid[])", [users.map(u => u.access_role_id).filter(Boolean)]);
      await copy("user", "WHERE t.id=ANY($1::uuid[])", [ids]);
      for (const table of ["account", "two_factors", "session"]) await copy(table, "WHERE t.user_id=ANY($1::uuid[])", [ids]);
      await client.query(`UPDATE ${q(targetSchema)}.partner_companies SET negative_wallet_warning_enabled=(id=$1::uuid),scheduled_settlement_currency=NULL,scheduled_settlement_currency_effective_at=NULL`, [users.find(u => u.email === "finance.lab@fourthpiramida.com").partner_company_id]);
      if (before !== await fingerprint(targetSchema)) throw Error("Credential preservation check failed.");
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    const result = { sourceSchema, targetSchema, database: source.pathname.slice(1), host: source.hostname, port: source.port, createdAt: new Date().toISOString(), preservedUsers: users, accountFingerprint: before, active: false };
    fs.writeFileSync(file, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ targetSchema, preservedUsers: users.map(u => ({ email: u.email, role: u.role })), credentialsUnchanged: true, active: false }, null, 2));
  } else if (process.argv.includes("--activate")) {
    const plan = JSON.parse(fs.readFileSync(file, "utf8"));
    if (plan.sourceSchema !== sourceSchema || plan.active) throw Error("The active source changed or transition already completed.");
    const ready = JSON.parse(fs.readFileSync(path.join(evidence, "verified.json"), "utf8"));
    if (ready.schema !== plan.targetSchema || !ready.passed) throw Error("Dataset verification is required before activation.");
    const ids = plan.preservedUsers.map(u => u.id);
    for (const schema of [sourceSchema, plan.targetSchema]) {
      const result = await client.query(`SELECT md5(coalesce(string_agg(row_to_json(a)::text,'' ORDER BY a.id),'')) fingerprint FROM ${q(schema)}.account a WHERE user_id=ANY($1::uuid[])`, [ids]);
      if (result.rows[0].fingerprint !== plan.accountFingerprint) throw Error("Credentials changed during preparation. Refresh preserved auth before activation.");
    }
    // Refresh active sessions so the user's current browser remains signed in.
    await client.query(`INSERT INTO ${q(plan.targetSchema)}.session SELECT (json_populate_record(NULL::${q(plan.targetSchema)}.session,row_to_json(t))).* FROM ${q(sourceSchema)}.session t WHERE t.user_id=ANY($1::uuid[]) ON CONFLICT (id) DO UPDATE SET expires_at=EXCLUDED.expires_at,updated_at=EXCLUDED.updated_at`, [ids]);
    const envPath = path.join(root, ".env"), original = fs.readFileSync(envPath, "utf8");
    const current = require("dotenv").parse(original);
    if (current.DATABASE_URL !== source.href && new URL(current.DATABASE_URL).searchParams.get("schema") !== sourceSchema) throw Error("The environment changed during preparation.");
    const target = new URL(source); target.searchParams.set("schema", plan.targetSchema);
    const replacement = `DATABASE_URL="${target.href}"`;
    if (!/^DATABASE_URL\s*=/m.test(original)) throw Error("DATABASE_URL entry not found.");
    fs.writeFileSync(path.join(evidence, ".env.before"), original);
    let updated = original.replace(/^DATABASE_URL\s*=.*$/m, replacement);
    // This is a fictional demonstration. Preserve the old settings in the rollback file.
    for (const [key,value] of [["SMTP_HOST",""],["SMTP_FROM",""],["FX_PROVIDER","DISABLED"],["DOCUMENT_LOCAL_DIR",path.join(root,".local/documents").replaceAll("\\","/")],["PRODUCT_IMAGE_DIRECTORY",path.join(root,".local/product-images").replaceAll("\\","/")]]) {
      const entry = `${key}="${value}"`, pattern = new RegExp(`^${key}\\s*=.*$`, "m");
      updated = pattern.test(updated) ? updated.replace(pattern, entry) : updated + `\n${entry}\n`;
    }
    fs.writeFileSync(envPath, updated);
    plan.active = true; plan.activatedAt = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify(plan, null, 2));
    console.log(JSON.stringify({ activeSchema: plan.targetSchema, rollbackSchema: sourceSchema, credentialsUnchanged: true }));
  } else console.log("Use --prepare to create a fresh schema, then --activate after verification. Existing business rows are never rewritten.");
} finally { await client.end(); }
