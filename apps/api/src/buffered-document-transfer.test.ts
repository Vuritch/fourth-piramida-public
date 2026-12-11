import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import test from "node:test";
import express from "express";
import { bufferedDocumentTransfer } from "./buffered-document-transfer.js";

test("document admission holds a slot until an aborted handler actually settles", async () => {
  const app = express();
  const waiting: (() => void)[] = [];
  app.get("/file", bufferedDocumentTransfer(async (_req, res) => {
    await new Promise<void>(resolve => waiting.push(resolve));
    if (!res.destroyed) res.end("done");
  }));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/file`;
  const first = request(url); first.on("error", () => {}); first.end();
  const second = request(url); second.on("error", () => {}); second.end();
  try {
    while (waiting.length < 2) await new Promise(resolve => setTimeout(resolve, 10));
    first.destroy(); second.destroy();
    await new Promise(resolve => setTimeout(resolve, 30));
    const busy = await fetch(url);
    assert.equal(busy.status, 503); assert.equal(busy.headers.get("retry-after"), "2");
    assert.equal((await busy.json() as {error:string}).error, "DOCUMENTS_BUSY");
    waiting.splice(0).forEach(resolve => resolve());
    await new Promise(resolve => setTimeout(resolve, 30));
    const resumed = fetch(url);
    while (!waiting.length) await new Promise(resolve => setTimeout(resolve, 10));
    waiting.shift()!();
    assert.equal(await (await resumed).text(), "done");
  } finally { waiting.splice(0).forEach(resolve => resolve()); server.closeAllConnections(); server.close(); await once(server, "close"); }
});
