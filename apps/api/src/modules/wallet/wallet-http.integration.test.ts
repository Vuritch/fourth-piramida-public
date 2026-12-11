import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

const url = process.env["TEST_DATABASE_URL"];
test("Wallet HTTP: real sessions, tenant boundaries, proof claims, reviewed approvals and replay", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js"), { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
  const partner = await db.partnerCompany.create({ data: { legalName: "HTTP fictional wallet Partner", status: "ACTIVE" } }), other = await db.partnerCompany.create({ data: { legalName: "Other HTTP fictional wallet Partner", status: "ACTIVE" } });
  const password = "Fictional-wallet-test-password-2026!", hash = await (await auth.$context).password.hash(password);
  async function user(role: "PLATFORM_ADMIN" | "PARTNER_ADMIN", partnerCompanyId: string | null) { const row = await db.user.create({ data: { name: "HTTP Wallet tester", email: `wallet-http-${randomUUID()}@example.invalid`, emailVerified: true, role, partnerCompanyId } }); await db.account.create({ data: { userId: row.id, accountId: row.id, providerId: "credential", password: hash } }); return row; }
  const admin = await user("PLATFORM_ADMIN", null), agency = await user("PARTNER_ADMIN", partner.id), stranger = await user("PARTNER_ADMIN", other.id);
  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1"); await once(server, "listening"); const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const endpoint = (platform: boolean, pid = partner.id) => `/api/${platform ? "platform" : "partner"}/wallet/accounts/${pid}`;
  async function login(email: string) { const r = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email, password }) }); assert.equal(r.status, 200, await r.text()); return r.headers.getSetCookie().map(s => s.split(";")[0]).join("; "); }
  const adminCookie = await login(admin.email), partnerCookie = await login(agency.email), otherCookie = await login(stranger.email);
  const get = (path: string, cookie = partnerCookie) => fetch(base + path, { headers: { cookie } });
  async function post(path: string, body: unknown, cookie = partnerCookie, origin = "http://localhost:3000") { return fetch(base + path, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body) }); }
  const action = (name: string, body: unknown, platform = false) => post(endpoint(platform) + "/actions/" + name, body, platform ? adminCookie : partnerCookie);
  let topupId = "", methodId = "", receiptId = "", quoteId = "";
  try {
    await t.test("unauthenticated, wrong-role, cross-Partner and cross-origin actions are rejected", async () => {
      assert.equal((await fetch(base + endpoint(false))).status, 401);
      assert.equal((await get(endpoint(true))).status, 403);
      assert.equal((await get(endpoint(false), otherCookie)).status, 404);
      assert.equal((await post(endpoint(false) + "/actions/transfer", {}, partnerCookie, "https://untrusted.example.invalid")).status, 403);
      assert.equal((await action("policy", { mode: "REQUIRED", global: true, reason: "Partner cannot change payment policy" })).status, 403);
      // WA-01: Admin cannot confirm a deduction on behalf of the partner
      assert.equal((await action("deduction-confirm", { id: randomUUID(), action: "APPROVE" }, true)).status, 403);
      // WA-02: Admin cannot submit consent=true for revised payout terms; partner cannot submit consent=false
      assert.equal((await action("payout-revise", { id: randomUUID(), expectedVersion: 0, quoteId: randomUUID(), reason: "Staff unauthorized consent", consent: true }, true)).status, 403);
      assert.equal((await action("payout-revise", { id: randomUUID(), expectedVersion: 0, quoteId: randomUUID(), reason: "Partner proposal", consent: false }, false)).status, 403);
    });
    await t.test("Admin publishes instructions, Partner uploads private evidence and submits a zero-credit request", async () => {
      const m = await action("method", { name: "Fictional HTTP bank", kind: "BANK_TRANSFER", currencies: ["USD"], details: { Account: "Fictional receiving account", Instructions: "Use your bank transaction reference" }, status: "PUBLISHED", reason: "Publish fictional bank instructions" }, true); assert.equal(m.status, 200, await m.clone().text());
      const config = await (await get(endpoint(false) + "/configuration")).json() as { data: { methods: { revisions: { id: string }[] }[] } }; methodId = config.data.methods.find(v => v.revisions[0])!.revisions[0]!.id;
      const upload = await fetch(base + endpoint(false) + "/receipts/WALLET_TOP_UP", { method: "POST", headers: { cookie: partnerCookie, origin: "http://localhost:3000", "content-type": "application/pdf", "x-file-name": "fictional-proof.pdf" }, body: `%PDF-1.7 fictional receipt ${randomUUID()}` }); assert.equal(upload.status, 201, await upload.clone().text()); receiptId = (await upload.json() as { data: { id: string } }).data.id;
      const r = await action("top-up", { requestId: randomUUID(), methodRevisionId: methodId, receiptId, amount: "20", currency: "USD", reference: randomUUID() }); assert.equal(r.status, 200, await r.clone().text()); topupId = (await r.json() as { data: { id: string } }).data.id;
      assert.equal((await db.walletTopUpRequest.findUniqueOrThrow({ where: { id: topupId } })).status, "PENDING_REVIEW");
      assert.equal((await get(endpoint(false) + `/receipts/${receiptId}`, otherCookie)).status, 404);
      const receipt = await get(endpoint(true) + `/receipts/${receiptId}`, adminCookie); assert.equal(receipt.status, 200); assert.match(receipt.headers.get("cache-control") ?? "", /no-store/); assert.equal(receipt.headers.get("x-content-type-options"), "nosniff");
    });
    await t.test("approval requires an authoritative preview; concurrent HTTP retries credit once", async () => {
      const calculation = { id: topupId, expectedVersion: 0, gross: "20", fee: "0", zeroFeesConfirmed: true, reason: "Verified fictional HTTP offline payment", duplicatesVerified: true };
      assert.equal((await action("top-up-decision", { ...calculation, requestId: randomUUID(), decision: "APPROVE" }, true)).status, 422);
      const preview = await action("top-up-preview", calculation, true); assert.equal(preview.status, 200, await preview.clone().text()); quoteId = (await preview.json() as { data: { id: string } }).data.id;
      const body = { ...calculation, quoteId, requestId: randomUUID(), decision: "APPROVE" };
      const replies = await Promise.all([action("top-up-decision", body, true), action("top-up-decision", body, true)]); assert.deepEqual(replies.map(r => r.status), [200, 200]);
      assert.equal((await action("top-up-decision", { ...body, gross: "21" }, true)).status, 409);
      assert.equal(await db.financialOperation.count({ where: { partnerCompanyId: partner.id, action: "TOP_UP_APPROVED" } }), 1);
      const summary = await (await get(endpoint(false))).json() as { data: { total: string } }; assert.equal(summary.data.total, "20.00");
    });
    await t.test("bank destination ordinary reads are masked and suspended company access fails closed", async () => {
      const r = await action("destination", { label: "Private HTTP bank", accountName: "Fictional Agency", bankName: "Fictional bank", accountNumber: "1234567890123456", currencies: ["USD"], reason: "Submit fictional private bank destination" }); assert.equal(r.status, 200, await r.clone().text());
      const config = await get(endpoint(false) + "/configuration"), text = await config.text(); assert.ok(!text.includes("1234567890123456")); assert.ok(!text.includes("encryptedDetails"));
      await db.partnerCompany.update({ where: { id: partner.id }, data: { status: "SUSPENDED" } }); assert.equal((await get(endpoint(false))).status, 403);
    });
  } finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); await db.$disconnect(); }
});
