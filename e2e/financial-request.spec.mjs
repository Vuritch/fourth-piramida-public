import { test, expect } from "@playwright/test";
import { PendingFinancialRequest } from "../apps/web/lib/pending-financial-request.ts";

test("financial retries retain their ID and timestamp until success or a changed form", () => {
  const pending = new PendingFinancialRequest();
  const first = pending.prepare("partner/a", { amount: "10.00", receiptId: "receipt" }, true);
  expect(pending.prepare("partner/a", { amount: "10.00", receiptId: "receipt" }, true)).toEqual(first);
  expect(pending.prepare("partner/b", { amount: "10.00", receiptId: "receipt" }, true).requestId).not.toBe(first.requestId);
  expect(pending.prepare("partner/a", { amount: "11.00", receiptId: "receipt" }, true).requestId).not.toBe(first.requestId);
  const beforeSuccess = pending.prepare("partner/a", { amount: "10.00" });
  pending.clear();
  expect(pending.prepare("partner/a", { amount: "10.00" }).requestId).not.toBe(beforeSuccess.requestId);
});
