import assert from "node:assert/strict";
import test from "node:test";
import { assertPartnerWorkspaceSeedAllowed, demoPdf } from "./partner-workspace-seed.js";

test("targeted Partner seed needs explicit local acknowledgement and refuses production or remote data", () => {
  const local = "postgresql://fixture:fixture@127.0.0.1:5432/fixture?schema=public";
  assert.doesNotThrow(() => assertPartnerWorkspaceSeedAllowed(local, "test1@gmail.com", "development", "true"));
  assert.throws(() => assertPartnerWorkspaceSeedAllowed(local, "test1@gmail.com", "production", "true"));
  assert.throws(() => assertPartnerWorkspaceSeedAllowed(local.replace("127.0.0.1", "remote.example.invalid"), "test1@gmail.com", "development", "true"));
  assert.throws(() => assertPartnerWorkspaceSeedAllowed(local, "test1@gmail.com", "development", undefined));
  assert.throws(() => assertPartnerWorkspaceSeedAllowed(local, "invalid", "development", "true"));
});

test("demo PDF has valid byte offsets and escapes literal text", () => {
  const output = demoPdf("Voucher (fictional) \\ demo").toString();
  const xref = Number(output.match(/startxref\n(\d+)/)?.[1]);
  assert.equal(output.slice(xref, xref + 4), "xref");
  for (const [index, line] of output.slice(xref).split("\n").slice(3, 8).entries()) {
    const offset = Number(line.slice(0, 10));
    assert.equal(output.slice(offset, offset + 7), `${index + 1} 0 obj`);
  }
  assert(output.includes("\\(fictional\\)"));
});
