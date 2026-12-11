import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "./app.js";

test("invalid compressed JSON and unsupported encodings have clear client errors", async () => {
  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  try {
    for (const [encoding, status, code] of [["gzip", 400, "INVALID_REQUEST_BODY"], ["unknown", 415, "UNSUPPORTED_ENCODING"]] as const) {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/not-a-route`, {
        method: "POST", headers: { "content-type": "application/json", "content-encoding": encoding }, body: "broken compressed body" });
      assert.equal(response.status, status); const body = await response.json() as {error:string;message:string};
      assert.equal(body.error, code); assert.ok(body.message.length > 20); assert.equal("stack" in body, false);
    }
  } finally { server.closeAllConnections(); server.close(); await once(server, "close"); }
});
