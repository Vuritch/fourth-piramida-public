import assert from "node:assert/strict";
import test from "node:test";
const { preparePdfDownload } = await import(new URL("../../web/lib/pdf-download.ts", import.meta.url).href);
const source = "/api/platform/bookings/submitted/sample/voucher.pdf", token = "a".repeat(64);
const ready = { downloadUrl: `${source}?download=${token}`, filename: "voucher-FP-123-de.pdf", locale: "de" };

test("PDF preparation fetches JSON only and hands the file URL to the browser", async (context) => {
  let requests = 0;
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests++; assert.equal(url, source.replace("voucher.pdf", "voucher-download"));
    assert.equal(init.method, "POST"); assert.equal(new Headers(init.headers).get("accept"), "application/json");
    assert.deepEqual(JSON.parse(init.body as string), { locale: "de" });
    return Response.json({ data: ready }, { status: 201 });
  });
  assert.deepEqual(await preparePdfDownload(source, "de", "voucher"), { downloadUrl: ready.downloadUrl, filename: ready.filename });
  assert.equal(requests, 1, "JavaScript must never fetch the PDF attachment intercepted by a download manager");
});
test("PDF preparation rejects malformed metadata and external or different document URLs", async (context) => {
  for (const data of [null, {}, { ...ready, downloadUrl: "http://[" }, { ...ready, downloadUrl: "https://external.invalid/file.pdf" }, { ...ready, downloadUrl: `/api/platform/other/pdf?download=${token}` }, { ...ready, locale: "en" }, { ...ready, downloadUrl: `${source}?download=invalid` }]) {
    context.mock.method(globalThis, "fetch", async () => Response.json({ data }));
    await assert.rejects(preparePdfDownload(source, "de", "voucher"), /could not be prepared/);
  }
});
test("PDF preparation preserves eligibility errors and rejects malformed success replies", async (context) => {
  context.mock.method(globalThis, "fetch", async () => Response.json({ message: "A voucher is available after the booking is confirmed." }, { status: 409 }));
  await assert.rejects(preparePdfDownload(source, "de", "voucher"), /after the booking is confirmed/);
  context.mock.method(globalThis, "fetch", async () => Response.json({ message: "Invalid response" }));
  await assert.rejects(preparePdfDownload(source, "de", "voucher"), /unexpected response/);
});
