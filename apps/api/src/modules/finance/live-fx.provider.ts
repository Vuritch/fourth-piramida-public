import { z } from "zod";
export type LiveRateBatch = { provider: string; source: string; base: "USD"; rateTimestamp: Date;
  fetchedAt: Date; nextUpdateAt: Date; rates: Record<string, string> };
export interface LiveFxProvider { readonly identity?: { provider: string; source: string }; fetchRates(at: Date): Promise<LiveRateBatch>; }
export class LiveFxUnavailableError extends Error {}
const payload = z.object({ result: z.literal("success"), base_code: z.literal("USD"),
  time_last_update_unix: z.number().int().positive(), time_next_update_unix: z.number().int().positive(),
  rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive()),
});
const payloadV4 = z.object({
  base: z.literal("USD"),
  time_last_updated: z.number().int().positive(),
  rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive()),
});
export class ExchangeRateApiProvider implements LiveFxProvider {
  get identity() { return { provider: "EXCHANGE_RATE_API", source: this.endpoint }; }
  constructor(private readonly endpoint: string, private readonly maxAgeHours: number,
    private readonly fetcher: typeof fetch = fetch,
    private readonly fallbackEndpoint: string = "https://api.exchangerate-api.com/v4/latest/USD") {}

  async fetchRates(at: Date): Promise<LiveRateBatch> {
    try {
      return await this.fetchFromUrl(this.endpoint, at);
    } catch (primaryError) {
      if (this.fallbackEndpoint && this.fallbackEndpoint !== this.endpoint) {
        try {
          return await this.fetchFromUrl(this.fallbackEndpoint, at);
        } catch {
          throw primaryError;
        }
      }
      throw primaryError;
    }
  }

  private async fetchFromUrl(url: string, at: Date): Promise<LiveRateBatch> {
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(10000), redirect: "error" });
    if (!response.ok) throw new LiveFxUnavailableError("The live FX provider is unavailable.");
    const json = await response.json();
    const raw = payload.safeParse(json);
    if (raw.success) {
      if (raw.data.rates["USD"] !== 1 || ["EUR", "GBP", "EGP"].some((code) => !raw.data.rates[code])) {
        throw new LiveFxUnavailableError("The live FX provider returned incomplete rates.");
      }
      const rateTimestamp = new Date(raw.data.time_last_update_unix * 1000);
      if (rateTimestamp.getTime() > at.getTime() + 300000 || at.getTime() - rateTimestamp.getTime() > this.maxAgeHours * 3600000) {
        throw new LiveFxUnavailableError("The live FX provider returned stale or invalid rates.");
      }
      return { provider: "EXCHANGE_RATE_API", source: this.endpoint, base: "USD", rateTimestamp,
        fetchedAt: at, nextUpdateAt: new Date(raw.data.time_next_update_unix * 1000),
        rates: Object.fromEntries(["USD", "EUR", "GBP", "EGP"].map((code) => [code, raw.data.rates[code]!.toFixed(8)])) };
    }
    const rawV4 = payloadV4.safeParse(json);
    if (rawV4.success) {
      if (rawV4.data.rates["USD"] !== 1 || ["EUR", "GBP", "EGP"].some((code) => !rawV4.data.rates[code])) {
        throw new LiveFxUnavailableError("The live FX provider returned incomplete rates.");
      }
      const rateTimestamp = new Date(rawV4.data.time_last_updated * 1000);
      if (rateTimestamp.getTime() > at.getTime() + 300000 || at.getTime() - rateTimestamp.getTime() > this.maxAgeHours * 3600000) {
        throw new LiveFxUnavailableError("The live FX provider returned stale or invalid rates.");
      }
      return { provider: "EXCHANGE_RATE_API", source: this.endpoint, base: "USD", rateTimestamp,
        fetchedAt: at, nextUpdateAt: new Date(rateTimestamp.getTime() + 24 * 3600000),
        rates: Object.fromEntries(["USD", "EUR", "GBP", "EGP"].map((code) => [code, rawV4.data.rates[code]!.toFixed(8)])) };
    }
    throw new LiveFxUnavailableError("The live FX provider returned incomplete rates.");
  }
}
