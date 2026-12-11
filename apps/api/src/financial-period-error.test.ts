import assert from "node:assert/strict";
import test from "node:test";
import { financialPeriodConflict } from "./financial-period-error.js";
test("closed period markers survive nested adapter causes without exposing driver messages", () => {
  const cause: Record<string, unknown> = { message: "secret SQL FINANCIAL_PERIOD_CLOSED" };
  cause["cause"] = cause;
  const error = new Error("Driver failed", { cause: { originalError: cause } });
  assert.match(financialPeriodConflict(error) ?? "", /period is closed/);
  assert.equal(financialPeriodConflict(new Error("unrelated query failed")), null);
  assert.match(financialPeriodConflict({ meta: { driverAdapterError: { cause: { message: "STATEMENT_SNAPSHOT_STALE" } } } }) ?? "", /Void this statement/);
});
