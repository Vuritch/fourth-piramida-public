import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("mail outbox retries durably, expires stale links, and claims once across workers", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An isolated database is required.");
  process.env["DATABASE_URL"] = url;
  const { database } = await import("./database.js");
  const { deliverQueuedMail } = await import("./mail.js");
  const { sealData } = await import("./sealed-data.js");
  const ids: string[] = [];
  try {
    await database.outboundMail.deleteMany(); // Isolated schema, sequential test runner only.
    // This fixture uses no real recipient and no external SMTP calls.
    const suffix = randomUUID();
    const envelope = sealData(JSON.stringify({ to: `${suffix}@example.invalid`, subject: "Test", body: "Secret link" }), "mail-outbox");
    const row = await database.outboundMail.create({ data: { envelope, expiresAt: new Date(Date.now() + 600000) } }); ids.push(row.id);
    await deliverQueuedMail(async () => { throw new Error("Simulated failure"); }, 1);
    const failed = await database.outboundMail.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(failed.status, "PENDING"); assert.equal(failed.attempts, 1); assert.ok(failed.nextAttemptAt > new Date());
    assert.equal(failed.lastError, "Error"); assert.equal(failed.envelope, envelope);
    await database.outboundMail.update({ where: { id: row.id }, data: { nextAttemptAt: new Date(0) } });
    let deliveries = 0;
    await Promise.all([deliverQueuedMail(async (message) => { assert.equal(message.body, "Secret link"); deliveries++; }, 1),
      deliverQueuedMail(async () => { deliveries++; }, 1)]);
    assert.equal(deliveries, 1);
    const sent = await database.outboundMail.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(sent.status, "SENT"); assert.equal(sent.envelope, null); assert.equal(sent.attempts, 2);
    const expired = await database.outboundMail.create({ data: { envelope, expiresAt: new Date(0) } }); ids.push(expired.id);
    await deliverQueuedMail(async () => { throw new Error("Expired messages must not send"); }, 1);
    assert.equal((await database.outboundMail.findUniqueOrThrow({ where: { id: expired.id } })).status, "EXPIRED");
  } finally { await database.outboundMail.deleteMany({ where: { id: { in: ids } } }); await database.$disconnect(); }
});
