import assert from "node:assert/strict";
import test from "node:test";
import { DocumentDownloadStore } from "./document-download-store.js";
import { database } from "../../database.js";
assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
test.after(async () => { await database.preparedDocumentDownload.deleteMany({ where: { actorId: "owner" } }); await database.$disconnect(); });
const pdf = { actorId: "owner", scope: "agency", kind: "voucher" as const, id: "booking", bytes: Buffer.from("%PDF-1.7\nsample"), filename: "voucher-de.pdf", locale: "de" };
test("prepared PDF tickets bind to the actor, tenant, document and kind across store instances", async () => {
  const store = new DocumentDownloadStore(); const ticket = (await store.put(pdf))!;
  assert.match(ticket.token, /^[a-f0-9]{64}$/);
  assert.equal((await store.get(ticket.token, pdf))?.filename, pdf.filename);
  assert.deepEqual((await new DocumentDownloadStore().get(ticket.token, pdf))?.bytes, pdf.bytes);
  for (const binding of [{ ...pdf, actorId: "other" }, { ...pdf, scope: null }, { ...pdf, id: "other" }, { ...pdf, kind: "statement" as const }]) assert.equal(await store.get(ticket.token, binding), null);
  assert.equal(await store.get("invalid", pdf), null);
  await database.preparedDocumentDownload.deleteMany({ where: { actorId: pdf.actorId } });
});
test("prepared documents expire and enforce shared storage bounds without discarding unexpired downloads", async () => {
  let now = 100; const store = new DocumentDownloadStore(() => now, 50, pdf.bytes.length);
  const first = (await store.put(pdf))!; assert.equal(await new DocumentDownloadStore(() => now, 50, pdf.bytes.length).put(pdf), null); assert.ok(await store.get(first.token, pdf));
  now = 150; assert.equal(await store.get(first.token, pdf), null); assert.ok(await store.put(pdf));
  await assert.rejects(new DocumentDownloadStore().put({ ...pdf, bytes: Buffer.from("not a PDF") }), /Invalid generated PDF/);
});
