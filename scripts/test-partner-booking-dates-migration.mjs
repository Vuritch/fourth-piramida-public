import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createOwnedTestSchema, dropOwnedTestSchema } from "./test-schema.mjs";
const require = createRequire(new URL("../packages/database/package.json", import.meta.url));
require("dotenv").config({ path: new URL("../.env", import.meta.url), quiet: true });
const { Client } = require("pg");
test("date-rule migration preserves existing targets, bounds, bookings and guide references", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL), schema = `fp_test_partner_dates_${Date.now()}`;
  url.searchParams.set("schema", schema); assert.equal(await createOwnedTestSchema(url.toString()), true);
  const client = new Client({ connectionString: url.toString() });
  try {
    await client.connect(); await client.query(`SET search_path TO "${schema}"`);
    await client.query(`CREATE TABLE products(id uuid PRIMARY KEY, guide_language_mode text, partner_access_mode text);
      CREATE TABLE product_access_rules(id uuid PRIMARY KEY, product_id uuid NOT NULL REFERENCES products(id), effect text NOT NULL, target text NOT NULL, group_id uuid, partner_company_id uuid, start_date date, end_date date);
      CREATE TABLE booking_references(id uuid PRIMARY KEY, product_id uuid REFERENCES products(id), guide_assignment_id uuid);`);
    const product = randomUUID(), group = randomUUID(), partner = randomUUID(), guide = randomUUID();
    await client.query("INSERT INTO products VALUES ($1,'REQUIRED','RESTRICTED')", [product]);
    await client.query("INSERT INTO booking_references VALUES ($1,$2,$3)", [randomUUID(), product, guide]);
    await client.query("INSERT INTO product_access_rules VALUES ($1,$2,'ALLOW','GROUP',$3,NULL,'2026-10-01','2099-10-31'), ($4,$2,'DENY','PARTNER',NULL,$5,NULL,NULL)", [randomUUID(), product, group, randomUUID(), partner]);
    const before = (await client.query("SELECT * FROM product_access_rules ORDER BY id")).rows;
    await client.query(fs.readFileSync(new URL("../packages/database/prisma/migrations/20261024140000_partner_booking_dates/migration.sql", import.meta.url), "utf8"));
    const after = (await client.query("SELECT * FROM product_access_rules ORDER BY id")).rows;
    assert.deepEqual(after.map(({ schedule_id, ...rule }) => rule), before);
    assert.ok(after.every(rule => rule.schedule_id === rule.id));
    const schedules = (await client.query("SELECT * FROM product_access_schedules ORDER BY id")).rows;
    assert.equal(schedules.length, 2); assert.ok(schedules.every(row => row.schedule_type === "EVERY_DAY"));
    assert.equal((await client.query("SELECT guide_language_mode FROM products")).rows[0].guide_language_mode, "NONE");
    assert.equal((await client.query("SELECT partner_access_mode FROM products")).rows[0].partner_access_mode, "RESTRICTED");
    assert.equal((await client.query("SELECT guide_assignment_id FROM booking_references")).rows[0].guide_assignment_id, guide);
  } finally { await client.end(); await dropOwnedTestSchema(url.toString()); }
});
