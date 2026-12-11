import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const { Client } = createRequire(new URL("../../../../../packages/database/package.json", import.meta.url))("pg") as typeof import("pg");

test("large chat histories produce bounded previews, personal counts and tenant-scoped status", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_/);
  const { database: db } = await import("../../database.js");
  const { ChatService, chatAccess } = await import("./chat.service.js");
  const service = new ChatService({ async put() {}, async get() { return Buffer.alloc(0); }, async remove() {} });
  const tag = randomUUID(), originalQuery = Client.prototype.query;
  const returned: number[] = [];
  try {
    const companies = await Promise.all(Array.from({ length: 52 }, (_, i) => db.partnerCompany.create({ data: { legalName: `Chat volume ${tag} ${i}`, status: "ACTIVE" } })));
    const admin = await db.user.create({ data: { name: "Volume admin", email: `${tag}-admin@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
    const owners = await Promise.all(companies.map((company, i) => db.user.create({ data: { name: "Volume owner", email: `${tag}-owner-${i}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } })));
    const owner = owners[0]!;
    const conversations = await Promise.all(companies.map(company => db.chatConversation.create({ data: { partnerCompanyId: company.id, sequence: 200 } })));
    for (const [index, conversation] of conversations.entries()) await db.chatMessage.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ conversationId: conversation.id,
      sequence: i + 1, senderId: i % 2 ? admin.id : owners[index]!.id, senderSide: i % 2 ? "PLATFORM" : "PARTNER", requestId: randomUUID(), requestHash: "0".repeat(64), body: `History message ${i + 1}` })) });
    const a = await chatAccess(admin.id), p = await chatAccess(owner.id);
    // Measure physical PostgreSQL result cardinality, rather than only JSON size:
    // an ORM can discard thousands of fetched rows before serializing its result.
    Object.defineProperty(Client.prototype, "query", { configurable: true, writable: true, value: function(this: unknown, ...args: unknown[]) {
      const sql = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string } | undefined)?.text;
      const monitored = typeof sql === "string" && /chat_messages/i.test(sql);
      const callback = args.at(-1);
      if (monitored && typeof callback === "function") args[args.length - 1] = (error: unknown, value: { rowCount?: number }) => {
        if (!error) returned.push(value.rowCount ?? 0);
        return Reflect.apply(callback, this, [error, value]);
      };
      const result = Reflect.apply(originalQuery, this, args);
      if (monitored && typeof callback !== "function" && result && typeof result.then === "function") return result.then((value: { rowCount?: number }) => { returned.push(value.rowCount ?? 0); return value; });
      return result;
    } });
    const first = await service.inbox(a, "", false);
    assert.equal(first.items.length, 50);
    assert.ok(first.items.every(row => row.latest?.body === "History message 200"));
    assert.equal(first.totalUnread, 5200);
    assert.ok(first.nextCursor);
    assert.ok(returned.length >= 3);
    assert.ok(returned.every(count => count <= 51), `Inbox fetched an unbounded result: ${returned.join(",")}`);
    const second = await service.inbox(a, "", false, first.nextCursor!);
    assert.equal(second.items.length, 2);
    assert.ok(second.items.every(row => !first.items.some(prior => prior.id === row.id)));
    assert.equal((await service.inbox(p, "", false)).items.length, 1);
    assert.equal((await service.unread(p)).totalUnread, 100);
    await service.read(p, conversations[0]!.id, 150);
    assert.equal((await service.unread(p)).totalUnread, 25);
    assert.equal((await service.unread(a)).totalUnread, 5200);
    const status = await service.status(p, conversations[0]!.id);
    assert.ok(!("items" in status));
    await assert.rejects(service.status(p, conversations[1]!.id), /unavailable/i);
    console.log(JSON.stringify({ finding: "F2", historyRows: 10400, conversations: 52, previews: first.items.length, queryResultRows: returned.slice(0, 3), responseBytes: Buffer.byteLength(JSON.stringify(first)) }));
  } finally {
    Object.defineProperty(Client.prototype, "query", { configurable: true, writable: true, value: originalQuery });
    await db.$disconnect();
  }
});
