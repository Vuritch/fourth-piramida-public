import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";

import { S3BookingDocumentStorage, DocumentStorageNotFoundError, DocumentStorageUnavailableError } from "./booking-document-storage.js";

test("private S3 document storage writes, reads, and removes only scoped document keys", async () => {
  const objects = new Map<string, Buffer>();
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    requests.push(`${request.method} ${path}`);
    if (request.method === "GET" && new URL(request.url!, "http://localhost").searchParams.has("versions")) {
      response.setHeader("content-type", "application/xml");
      response.end('<ListVersionsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated></ListVersionsResult>'); return;
    }
    if (!path.startsWith("/test-bucket/booking-documents/")) {
      response.writeHead(404).end(); return;
    }
    if (request.method === "PUT") {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(Buffer.from(part));
      if (objects.has(path)) { response.writeHead(412).end(); return; }
      objects.set(path, Buffer.concat(parts));
      response.writeHead(200, { etag: '"test-etag"' }).end(); return;
    }
    if (request.method === "GET") {
      const bytes = objects.get(path);
      if (!bytes) { response.writeHead(404).end(); return; }
      response.writeHead(200, { "content-length": bytes.length }); response.end(bytes); return;
    }
    if (request.method === "DELETE") {
      objects.delete(path); response.writeHead(204).end(); return;
    }
    response.writeHead(405).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const storage = new S3BookingDocumentStorage("test-bucket", "us-east-1",
      `http://127.0.0.1:${address.port}`, true,
      { accessKeyId: "test", secretAccessKey: "test" });
    const key = "11111111-1111-4111-8111-111111111111.blob";
    const bytes = Buffer.from("private test document");
    await storage.put(key, bytes);
    assert.deepEqual(await storage.get(key), bytes);
    await storage.remove(key);
    assert.equal(objects.size, 0);
    assert.deepEqual(requests, ["PUT /test-bucket/booking-documents/11111111-1111-4111-8111-111111111111.blob",
      "GET /test-bucket/booking-documents/11111111-1111-4111-8111-111111111111.blob",
      "DELETE /test-bucket/booking-documents/11111111-1111-4111-8111-111111111111.blob"]);
    await assert.rejects(() => storage.put("../outside.blob", bytes), /Invalid document storage key/);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("S3 retention removes every version and delete marker for the exact document key", async () => {
  const { S3BookingDocumentStorage } = await import("./booking-document-storage.js");
  const key = "11111111-1111-4111-8111-111111111111.blob", objectKey = `booking-documents/${key}`;
  const deleted: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://localhost");
    if (url.searchParams.has("versions")) {
      assert.equal(url.searchParams.get("prefix"), objectKey);
      response.setHeader("content-type", "application/xml");
      response.end(`<ListVersionsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated>
        <Version><Key>${objectKey}</Key><VersionId>first</VersionId></Version>
        <Version><Key>${objectKey}</Key><VersionId>second</VersionId></Version>
        <DeleteMarker><Key>${objectKey}</Key><VersionId>marker</VersionId></DeleteMarker>
        <Version><Key>${objectKey}.other</Key><VersionId>unrelated</VersionId></Version></ListVersionsResult>`); return;
    }
    if (request.method === "DELETE") { assert.equal(url.pathname, `/test-bucket/${objectKey}`); deleted.push(url.searchParams.get("versionId")!); response.writeHead(204).end(); return; }
    response.writeHead(405).end();
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  try {
    const address = server.address(); assert.ok(address && typeof address !== "string");
    const storage = new S3BookingDocumentStorage("test-bucket", "us-east-1", `http://127.0.0.1:${address.port}`, true, { accessKeyId: "test", secretAccessKey: "test" });
    await storage.purge(key);
    assert.deepEqual(deleted, ["first", "second", "marker"]);
  } finally { server.close(); await once(server, "close"); }
});

test("S3 missing objects, denied access and stalled reads/purges are bounded and classified", { timeout: 30000 }, async () => {
  const server = createServer((request, response) => {
    if (request.url?.includes("versions") || request.url?.includes("33333333")) return;
    response.setHeader("content-type", "application/xml");
    if (request.url?.includes("11111111")) response.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
    else response.writeHead(403).end("<Error><Code>AccessDenied</Code></Error>");
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const storage = new S3BookingDocumentStorage("test-bucket", "us-east-1", `http://127.0.0.1:${address.port}`, true, { accessKeyId: "test", secretAccessKey: "test" });
  try {
    await assert.rejects(storage.get("11111111-1111-4111-8111-111111111111.blob"), DocumentStorageNotFoundError);
    await assert.rejects(storage.get("22222222-2222-4222-8222-222222222222.blob"), DocumentStorageUnavailableError);
    const started = Date.now();
    await Promise.all([
      assert.rejects(storage.get("33333333-3333-4333-8333-333333333333.blob"), DocumentStorageUnavailableError),
      assert.rejects(storage.purge("33333333-3333-4333-8333-333333333333.blob"), DocumentStorageUnavailableError),
    ]);
    assert.ok(Date.now() - started >= 19000); assert.ok(Date.now() - started < 26000);
  } finally { server.closeAllConnections(); server.close(); await once(server, "close"); }
});
