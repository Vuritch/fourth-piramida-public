import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createOwnedTestSchema, dropOwnedTestSchema } from "./test-schema.mjs";

const require = createRequire(new URL("../packages/database/package.json", import.meta.url));
require("dotenv").config({path:new URL("../.env",import.meta.url),quiet:true});
const { Client } = require("pg");

test("Retiring review converts only review tours to Draft and preserves tour references and archive constraints", async()=>{
  const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL);
  const schema = `fp_test_product_status_${Date.now()}`;
  url.searchParams.set("schema",schema);
  assert.equal(await createOwnedTestSchema(url.toString()),true);
  const client = new Client({connectionString:url.toString()});
  try {
    await client.connect(); await client.query(`SET search_path TO "${schema}"`);
    await client.query(`CREATE TYPE product_status AS ENUM ('DRAFT','READY_FOR_REVIEW','PUBLISHED','UNPUBLISHED','ARCHIVED');
      CREATE TABLE products (id uuid PRIMARY KEY, status product_status NOT NULL DEFAULT 'DRAFT',
        updated_at timestamptz NOT NULL, archived_at timestamptz,
        CONSTRAINT products_archived_state_check CHECK ((status='ARCHIVED' AND archived_at IS NOT NULL) OR (status<>'ARCHIVED' AND archived_at IS NULL)));
      CREATE TABLE booking_references (id uuid PRIMARY KEY, product_id uuid NOT NULL REFERENCES products(id));`);
    const statuses = ["DRAFT","READY_FOR_REVIEW","PUBLISHED","UNPUBLISHED","ARCHIVED"];
    const ids = statuses.map(()=>randomUUID()), before = new Date("2020-01-01T00:00:00Z");
    for(const [index,status] of statuses.entries()) {
      await client.query("INSERT INTO products(id,status,updated_at,archived_at) VALUES ($1,$2,$3,$4)",[ids[index],status,before,status==="ARCHIVED"?before:null]);
      await client.query("INSERT INTO booking_references(id,product_id) VALUES ($1,$2)",[randomUUID(),ids[index]]);
    }
    await client.query(fs.readFileSync(new URL("../packages/database/prisma/migrations/20261022200000_remove_product_review_status/migration.sql",import.meta.url),"utf8"));
    const rows = (await client.query("SELECT * FROM products")).rows;
    assert.equal(rows.length,5);
    for(const [index,status] of statuses.entries()) {
      const row=rows.find(row=>row.id===ids[index]); assert.equal(row.status,status==="READY_FOR_REVIEW"?"DRAFT":status);
      assert.equal(row.archived_at?.toISOString()??null,status==="ARCHIVED"?before.toISOString():null);
      assert.equal(row.updated_at>before,status==="READY_FOR_REVIEW");
    }
    assert.equal((await client.query("SELECT count(*)::int AS count FROM booking_references")).rows[0].count,5);
    assert.deepEqual((await client.query("SELECT enum_range(NULL::product_status)::text[] AS statuses")).rows[0].statuses,["DRAFT","PUBLISHED","UNPUBLISHED","ARCHIVED"]);
    await assert.rejects(client.query("INSERT INTO products(id,status,updated_at) VALUES ($1,'READY_FOR_REVIEW',now())",[randomUUID()]),/invalid input value for enum/);
    await assert.rejects(client.query("INSERT INTO products(id,status,updated_at) VALUES ($1,'ARCHIVED',now())",[randomUUID()]),/products_archived_state_check/);
    const id=randomUUID();await client.query("INSERT INTO products(id,updated_at) VALUES ($1,now())",[id]);
    assert.equal((await client.query("SELECT status FROM products WHERE id=$1",[id])).rows[0].status,"DRAFT");
  } finally { await client.end(); await dropOwnedTestSchema(url.toString()); }
});
