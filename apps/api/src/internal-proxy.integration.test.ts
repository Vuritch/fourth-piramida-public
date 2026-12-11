import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

test("the Next proxy streams an upload before its final chunk and streams the download response", async () => {
  const { proxyRequest } = await import(new URL("../../web/lib/internal-api-proxy.ts", import.meta.url).href);
  const previousOrigin = process.env["API_INTERNAL_URL"];
  let signalFirstChunk!: () => void;
  const firstChunk = new Promise<void>((resolve) => { signalFirstChunk = resolve; });
  let finishDownload!: () => void;
  const releaseDownload = new Promise<void>((resolve) => { finishDownload = resolve; });
  let received = 0;
  let uploadHeaders: Record<string, string | string[] | undefined> = {};
  let uploadUrl = "";
  const server = createServer((request, response) => {
    uploadHeaders = request.headers;
    uploadUrl = request.url ?? "";
    request.on("data", (chunk: Buffer) => { received += chunk.length; signalFirstChunk(); });
    request.on("end", () => {
      response.setHeader("content-type", "application/octet-stream");
      response.setHeader("content-disposition", 'attachment; filename="stream-test.bin"');
      response.write("first");
      void releaseDownload.then(() => response.end("last"));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address.");
  process.env["API_INTERNAL_URL"] = `http://127.0.0.1:${address.port}`;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(value) { controller = value;
    value.enqueue(new Uint8Array(256 * 1024).fill(1)); } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pending = proxyRequest({ method: "POST", headers: new Headers({ "content-type": "application/octet-stream", "x-file-name": "passport.pdf", "x-document-code": "PASS", "x-passenger-ordinal": "2", "x-collector": "PARTNER", "x-visibility": "SHARED" }),
      nextUrl: new URL("http://localhost/api/upload?case=stream"), signal: new AbortController().signal, body }, "/upload?case=stream");
    await Promise.race([firstChunk, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Upload was buffered before reaching the API.")), 3000);
    })]);
    clearTimeout(timer);
    controller.enqueue(new Uint8Array(2 * 1024 * 1024).fill(2)); controller.close();
    const response = await pending;
    assert.equal(response.status, 200);
    assert.equal(received, 2304 * 1024);
    assert.equal(uploadUrl, "/upload?case=stream");
    assert.equal(uploadHeaders["x-file-name"], "passport.pdf");
    assert.equal(uploadHeaders["x-document-code"], "PASS");
    assert.equal(uploadHeaders["x-passenger-ordinal"], "2");
    assert.equal(uploadHeaders["x-collector"], "PARTNER");
    assert.equal(uploadHeaders["x-visibility"], "SHARED");
    assert.match(response.headers.get("content-disposition") ?? "", /stream-test.bin/);
    const reader = response.body!.getReader();
    assert.equal(new TextDecoder().decode((await reader.read()).value), "first");
    finishDownload();
    assert.equal(new TextDecoder().decode((await reader.read()).value), "last");
    assert.equal((await reader.read()).done, true);
  } finally {
    clearTimeout(timer); finishDownload();
    if (previousOrigin === undefined) delete process.env["API_INTERNAL_URL"];
    else process.env["API_INTERNAL_URL"] = previousOrigin;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
