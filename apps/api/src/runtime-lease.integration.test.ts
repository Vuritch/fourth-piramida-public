import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { database } from "./database.js";
import { acquireRuntimeLease, releaseRuntimeLease, renewRuntimeLease } from "./runtime-lease.js";

test("concurrent callers share one live-connection budget, release slots and recover expired leases", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const owner = randomUUID(), namespace = "lease-regression";
  try {
    const attempts = await Promise.all(Array.from({ length: 10 }, () => acquireRuntimeLease(namespace, owner, 6)));
    const leases = attempts.filter((lease): lease is { id: string } => lease !== null);
    assert.equal(leases.length, 6);
    assert.equal(await acquireRuntimeLease(namespace, owner, 6), null);
    assert.equal(await renewRuntimeLease(leases[0]!.id), true);
    await releaseRuntimeLease(leases[0]!.id);
    assert.ok(await acquireRuntimeLease(namespace, owner, 6));
    await database.runtimeLease.updateMany({ where: { namespace, ownerKey: owner }, data: { expiresAt: new Date(0) } });
    assert.equal(await renewRuntimeLease(leases[1]!.id), false);
    assert.ok(await acquireRuntimeLease(namespace, owner, 6));
    assert.equal(await database.runtimeLease.count({ where: { namespace, ownerKey: owner } }), 1);
  } finally { await database.runtimeLease.deleteMany({ where: { namespace, ownerKey: owner } }); await database.$disconnect(); }
});
