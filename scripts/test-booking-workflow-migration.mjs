import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createOwnedTestSchema, dropOwnedTestSchema } from "./test-schema.mjs";

const require = createRequire(new URL("../packages/database/package.json", import.meta.url));
require("dotenv").config({ path: new URL("../.env", import.meta.url), quiet: true });
const { Client } = require("pg");

test("Workflow rollout preserves historical evidence and applies future deadlines and terminal retention", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL);
  const schema = `fp_test_booking_rollout_${Date.now()}`;
  url.searchParams.set("schema", schema);
  assert.equal(await createOwnedTestSchema(url.toString()), true);
  const client = new Client({ connectionString: url.toString() });
  try {
    await client.connect(); await client.query(`SET search_path TO "${schema}"`);
    // The prior schema's migration-facing columns, including its immutable case guard.
    await client.query(`CREATE TYPE booking_exception_case_status AS ENUM ('PENDING','APPLIED','WAIVED','OVERRIDDEN','REJECTED');
      CREATE TABLE "user" (id uuid PRIMARY KEY, role text);
      CREATE TABLE bookings (id uuid PRIMARY KEY, product_id uuid, service_starts_at timestamptz, service_ends_at timestamptz,
        service_date date, departure_local_time text, exception_status text DEFAULT 'NONE', approval_status text DEFAULT 'CONFIRMED',
        completion_status text DEFAULT 'NOT_READY', updated_at timestamptz DEFAULT now(), operational_completed_at timestamptz,
        readiness_input_revision integer DEFAULT 0);
      CREATE TABLE product_availability_policies (product_id uuid PRIMARY KEY, local_start_time text, time_zone text);
      CREATE TABLE administrative_audit_events (id uuid PRIMARY KEY, category text, entity_type text, entity_id uuid, action text, detail text, created_at timestamptz);
      CREATE TABLE capacity_reservations (booking_id uuid PRIMARY KEY REFERENCES bookings(id), status text);
      CREATE TABLE capacity_reservation_events (id uuid PRIMARY KEY, booking_id uuid, status text, actor_id uuid, reason text, created_at timestamptz);
      CREATE TABLE booking_exception_cases (id uuid PRIMARY KEY, booking_id uuid REFERENCES bookings(id), kind text, status booking_exception_case_status,
        decided_at timestamptz, policy_snapshot jsonb);
      CREATE FUNCTION protect_decided_booking_exception_case() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'A decided booking exception is immutable.'; END; $$;
      CREATE TRIGGER booking_exception_case_final_guard BEFORE UPDATE OR DELETE ON booking_exception_cases
        FOR EACH ROW EXECUTE FUNCTION protect_decided_booking_exception_case();
      CREATE TABLE product_exception_rules (id uuid PRIMARY KEY, kind text);
      CREATE TABLE booking_documents (id uuid PRIMARY KEY, booking_id uuid, storage_key text, deleted_at timestamptz);
      CREATE TABLE booking_readiness_work (booking_id uuid PRIMARY KEY, requested_revision integer, status text, next_attempt_at timestamptz);
      CREATE TABLE ledger_evidence (id uuid PRIMARY KEY, booking_id uuid, type text, amount numeric);`);
    const product = randomUUID(), future = randomUUID(), old = randomUUID(), fallback = randomUUID(), completed = randomUUID(), legacy = randomUUID();
    const caseId = randomUUID(), ledgerId = randomUUID(), docId = randomUUID();
    const terminal = new Date(Date.now() - 3 * 86400000);
    await client.query("INSERT INTO product_availability_policies VALUES ($1,'09:00','UTC')", [product]);
    await client.query("INSERT INTO bookings(id,product_id,service_starts_at) VALUES ($1,$3,now()+interval '6 hours'),($2,$3,now()-interval '1 hour')", [future, old, product]);
    await client.query("INSERT INTO bookings(id,product_id,service_date) VALUES ($1,$2,CURRENT_DATE+2)", [fallback, product]);
    await client.query("INSERT INTO bookings(id,completion_status,operational_completed_at) VALUES ($1,'COMPLETED',$2)", [completed, terminal]);
    await client.query("INSERT INTO bookings(id,exception_status,updated_at) VALUES ($1,'NO_SHOW',now())", [legacy]);
    await client.query("INSERT INTO capacity_reservations VALUES ($1,'CONFIRMED')", [legacy]);
    await client.query("INSERT INTO booking_exception_cases VALUES ($1,$2,'NO_SHOW','APPLIED',$3,$4)", [caseId, legacy, terminal, { selectedRule: { kind: "NO_SHOW", chargeKind: "FULL" } }]);
    await client.query("INSERT INTO ledger_evidence VALUES ($1,$2,'NO_SHOW_CHARGE',100)", [ledgerId, legacy]);
    await client.query("INSERT INTO booking_documents VALUES ($1,$2,'retired-passport.pdf',now())", [docId, legacy]);
    await client.query("INSERT INTO product_exception_rules VALUES ($1,'NO_SHOW'),($2,'CANCELLATION')", [randomUUID(), randomUUID()]);
    await client.query(fs.readFileSync(new URL("../packages/database/prisma/migrations/20261023120000_booking_workflow_changes/migration.sql", import.meta.url), "utf8"));
    const rows = (await client.query("SELECT * FROM bookings")).rows, get = id => rows.find(row => row.id === id);
    assert.equal(get(future).document_cancellation_enabled, true);
    assert.equal(get(fallback).document_cancellation_enabled, true);
    assert.equal(get(old).document_cancellation_enabled, false);
    for (const id of [completed, legacy]) {
      assert.equal(get(id).document_closed_at.toISOString(), terminal.toISOString());
      assert.equal(get(id).document_cleanup_due_at.getTime(), terminal.getTime() + 86400000);
    }
    assert.equal(get(legacy).exception_status, "CANCELLED");
    assert.equal((await client.query("SELECT status FROM capacity_reservations")).rows[0].status, "RELEASED");
    assert.equal((await client.query("SELECT count(*)::int AS count FROM capacity_reservation_events")).rows[0].count, 1);
    const cancellation = (await client.query("SELECT * FROM booking_exception_cases WHERE id=$1", [caseId])).rows[0];
    assert.equal(cancellation.kind, "CANCELLATION"); assert.equal(cancellation.policy_snapshot.selectedRule.kind, "NO_SHOW");
    const evidence = (await client.query("SELECT detail FROM administrative_audit_events WHERE action='LEGACY_NO_SHOW_CASE_RETIRED'")).rows[0];
    assert.equal(JSON.parse(evidence.detail).kind, "NO_SHOW");
    assert.equal((await client.query("SELECT type FROM ledger_evidence WHERE id=$1", [ledgerId])).rows[0].type, "NO_SHOW_CHARGE");
    assert.equal((await client.query("SELECT count(*)::int AS count FROM product_exception_rules WHERE kind='NO_SHOW'")).rows[0].count, 0);
    assert.equal((await client.query("SELECT purge_claimed_at FROM booking_documents WHERE id=$1", [docId])).rows[0].purge_claimed_at, null);
    assert.deepEqual((await client.query("SELECT booking_id FROM booking_readiness_work ORDER BY booking_id")).rows.map(row => row.booking_id).sort(), [future, old, fallback].sort());
    const fresh = randomUUID(); await client.query("INSERT INTO bookings(id) VALUES ($1)", [fresh]);
    assert.equal((await client.query("SELECT document_cancellation_enabled FROM bookings WHERE id=$1", [fresh])).rows[0].document_cancellation_enabled, true);
  } finally {
    await client.query("ROLLBACK").catch(() => {}); await client.end(); await dropOwnedTestSchema(url.toString());
  }
});
