import assert from "node:assert/strict";
import test from "node:test";
import { ExchangeRateApiProvider } from "./live-fx.provider.js";
const at = new Date("2026-10-02T12:00:00Z");
const body = { result: "success", base_code: "USD", time_last_update_unix: at.getTime() / 1000 - 3600,
  time_next_update_unix: at.getTime() / 1000 + 86400, rates: { USD: 1, EUR: 0.9, GBP: 0.8, EGP: 50 } };
test("live provider validates completeness, success and a bounded source timestamp", async () => {
  const provider = (value: unknown, status = 200) => new ExchangeRateApiProvider("https://open.er-api.com/v6/latest/USD", 48,
    (async () => Response.json(value, { status })) as typeof fetch);
  assert.equal((await provider(body).fetchRates(at)).rates["EUR"], "0.90000000");
  for (const invalid of [{ ...body, result: "error" }, { ...body, base_code: "EUR" },
    { ...body, rates: { USD: 1, EUR: 0.9 } }, { ...body, rates: { ...body.rates, USD: 2 } },
    { ...body, time_last_update_unix: at.getTime() / 1000 - 49 * 3600 },
    { ...body, time_last_update_unix: at.getTime() / 1000 + 3600 }]) {
    await assert.rejects(provider(invalid).fetchRates(at));
  }
  await assert.rejects(provider({}, 503).fetchRates(at));
});
