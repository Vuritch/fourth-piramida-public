import { randomUUID } from "node:crypto";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { ExchangeRateApiProvider, LiveFxUnavailableError, type LiveFxProvider } from "./live-fx.provider.js";
import { parseRateScaled } from "./commercial-fx.service.js";
import { amountMinor, convertMinorAtRate, formatMinor } from "./collection-fx.service.js";

type Tx = Pick<typeof database, "liveFxObservation" | "bookingCustomerCollectionConversion" | "administrativeAuditEvent">;
const currencies = ["EUR", "GBP", "EGP"];
export class LiveFxService {
  private readonly maxAgeHours: number;
  constructor(private readonly provider: LiveFxProvider | null = env.FX_PROVIDER === "DISABLED" ? null :
    new ExchangeRateApiProvider(env.FX_PROVIDER_URL, env.FX_MAX_AGE_HOURS), maxAgeHours = env.FX_MAX_AGE_HOURS) {
    this.maxAgeHours = Math.min(24, Math.max(1, maxAgeHours));
  }
  async refresh(at = new Date(), force = false) {
    if (!this.provider) throw new LiveFxUnavailableError("The live FX provider is disabled. An admin override is required.");
    const latest = await database.liveFxObservation.findFirst({ where: this.provider.identity ?? { provider: { not: "MANUAL_OVERRIDE" } }, orderBy: { rateTimestamp: "desc" } });
    if (!force && latest && latest.nextUpdateAt > at && at.getTime() - latest.rateTimestamp.getTime() <= this.maxAgeHours * 3600000) return { refreshed: false, fetchedAt: latest.fetchedAt };
    const batch = await this.provider.fetchRates(at);
    if (batch.base !== "USD" || !batch.provider || !batch.source || !Number.isFinite(batch.rateTimestamp.getTime()) || !Number.isFinite(batch.fetchedAt.getTime()) || !Number.isFinite(batch.nextUpdateAt.getTime()) ||
      batch.rateTimestamp.getTime() > at.getTime() + 300000 || at.getTime() - batch.rateTimestamp.getTime() > this.maxAgeHours * 3600000 || batch.nextUpdateAt <= batch.rateTimestamp ||
      Math.abs(batch.fetchedAt.getTime()-at.getTime()) > 300000 || batch.fetchedAt.getTime() < batch.rateTimestamp.getTime()-300000 ||
      this.provider.identity && (batch.provider !== this.provider.identity.provider || batch.source !== this.provider.identity.source)) throw new LiveFxUnavailableError("The live FX provider returned stale or invalid rates.");
    const rows = currencies.map((quoteCurrencyCode) => {
      const unitsPerBase = batch.rates[quoteCurrencyCode];
      if (!unitsPerBase) throw new LiveFxUnavailableError("The live FX provider returned incomplete rates.");
      try { parseRateScaled(unitsPerBase); } catch { throw new LiveFxUnavailableError("The live FX provider returned invalid rates."); }
      return { baseCurrencyCode: batch.base, quoteCurrencyCode, unitsPerBase, provider: batch.provider, source: batch.source,
        rateTimestamp: batch.rateTimestamp, fetchedAt: batch.fetchedAt, nextUpdateAt: batch.nextUpdateAt };
    });
    const created = await database.$transaction(async (tx) => {
      const observations = await tx.liveFxObservation.createManyAndReturn({ data: rows, skipDuplicates: true, select: { id: true } });
      for (const observation of observations) await tx.administrativeAuditEvent.create({ data: { actorId: null, category: "FINANCE", entityType: "LIVE_FX_RATE", entityId: observation.id,
        action: "DAILY_FX_FETCHED", detail: JSON.stringify({ provider: batch.provider, source: batch.source, rateTimestamp: batch.rateTimestamp, fetchedAt: batch.fetchedAt }) } });
      return observations.length;
    });
    return { refreshed: created > 0, fetchedAt: batch.fetchedAt };
  }
  async current(at = new Date()) {
    return Promise.all(currencies.map(async (code) => ({ code, observation: await this.rate(code, at).catch(() => null) })));
  }
  async rate(code: string, at: Date, tx: Pick<Tx, "liveFxObservation"> = database) {
    const cutoff = new Date(at.getTime() - this.maxAgeHours * 3600000);
    const override = await tx.liveFxObservation.findFirst({ where: { baseCurrencyCode: "USD", quoteCurrencyCode: code,
      provider: "MANUAL_OVERRIDE", rateTimestamp: { lte: at, gt: new Date(at.getTime() - 24 * 3600000) } }, orderBy: { rateTimestamp: "desc" } });
    if (override) return override;
    const rate = await tx.liveFxObservation.findFirst({ where: { baseCurrencyCode: "USD", quoteCurrencyCode: code,
      ...(this.provider?.identity ?? (this.provider ? { provider: { not: "MANUAL_OVERRIDE" } } : { provider: "DISABLED" })), rateTimestamp: { lte: at, gte: cutoff } }, orderBy: { rateTimestamp: "desc" } });
    if (!rate) throw new LiveFxUnavailableError("No fresh FX rate is available. Refresh rates or ask an admin for an override.");
    return rate;
  }
  async ensureRate(code: string, at = new Date()) {
    try { await this.refresh(at); } catch { /* A bounded, validated cache remains usable. */ }
    return this.rate(code, at);
  }
  async override(code: string, unitsPerUsd: string, reason: string, actorId: string, at = new Date()) {
    if (!currencies.includes(code) || reason.trim().length < 10 || reason.length > 1000) throw new LiveFxUnavailableError("Choose a supported currency and explain the FX override.");
    try { parseRateScaled(unitsPerUsd); } catch { throw new LiveFxUnavailableError("Enter a positive FX rate with at most eight decimals."); }
    return database.$transaction(async (tx) => {
      const observation = await tx.liveFxObservation.create({ data: { id: randomUUID(), baseCurrencyCode: "USD", quoteCurrencyCode: code,
        unitsPerBase: unitsPerUsd, provider: "MANUAL_OVERRIDE", source: "Platform Admin", rateTimestamp: at, fetchedAt: at,
        nextUpdateAt: new Date(at.getTime() + 24 * 3600000), overrideReason: reason.trim(), actorId } });
      await tx.administrativeAuditEvent.create({ data: { actorId, category: "FINANCE", entityType: "LIVE_FX_RATE", entityId: observation.id,
        action: "FX_RATE_OVERRIDDEN", detail: JSON.stringify({ code, unitsPerUsd, reason, expiresAt: observation.nextUpdateAt }) } });
      return observation;
    });
  }
  async freezeCollection(tx: Tx, collection: { id: string; currencyCode: string; signedAmount: Parameters<typeof amountMinor>[0] },
    actorId: string, at = new Date(), targetSettlementCurrency?: string) {
    const sourceCurrency = collection.currencyCode.trim();
    const targetCurrency = targetSettlementCurrency?.trim() || "USD";
    if (sourceCurrency === targetCurrency) return null;

    let observation;
    let unitsPerSourceStr: string;
    let converted: bigint;

    const rateFor = async (code: string) => {
      try {
        return await this.rate(code, at, tx);
      } catch (err) {
        const fallback = await tx.liveFxObservation.findFirst({
          where: { baseCurrencyCode: "USD", quoteCurrencyCode: code },
          orderBy: { rateTimestamp: "desc" },
        });
        if (fallback) return fallback;
        throw err;
      }
    };

    if (sourceCurrency === "USD") {
      observation = await rateFor(targetCurrency);
      unitsPerSourceStr = observation.unitsPerBase.toFixed(8);
      converted = convertMinorAtRate(amountMinor(collection.signedAmount), unitsPerSourceStr);
    } else if (targetCurrency === "USD") {
      observation = await rateFor(sourceCurrency);
      const rateScaled = parseRateScaled(observation.unitsPerBase.toFixed(8));
      const inverseScaled = (10000000000000000n + rateScaled / 2n) / rateScaled;
      unitsPerSourceStr = `${inverseScaled / 100000000n}.${String(inverseScaled % 100000000n).padStart(8, "0")}`;
      converted = convertMinorAtRate(amountMinor(collection.signedAmount), unitsPerSourceStr);
    } else {
      const sourceObs = await rateFor(sourceCurrency);
      const targetObs = await rateFor(targetCurrency);
      observation = targetObs;
      const sRateScaled = parseRateScaled(sourceObs.unitsPerBase.toFixed(8));
      const tRateScaled = parseRateScaled(targetObs.unitsPerBase.toFixed(8));
      const crossScaled = (tRateScaled * 100000000n + sRateScaled / 2n) / sRateScaled;
      unitsPerSourceStr = `${crossScaled / 100000000n}.${String(crossScaled % 100000000n).padStart(8, "0")}`;
      converted = convertMinorAtRate(amountMinor(collection.signedAmount), unitsPerSourceStr);
    }

    if (converted === 0n || (converted < 0n ? -converted : converted) > 99999999999999n) throw new LiveFxUnavailableError("The converted collection is outside the supported money range.");
    return tx.bookingCustomerCollectionConversion.create({ data: { collectionId: collection.id, liveFxObservationId: observation.id,
      sourceSignedAmount: collection.signedAmount.toFixed(2), sourceCurrencyCode: sourceCurrency,
      settlementSignedAmount: formatMinor(converted), settlementCurrencyCode: targetCurrency, unitsPerSource: unitsPerSourceStr,
      reason: `Frozen ${observation.provider} rate from ${observation.rateTimestamp.toISOString()}`,
      approvedByUserId: actorId, approvedAt: at } });
  }
}
